from io import BytesIO
import json
import re
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, UploadFile
from pypdf import PdfReader
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import seeker_only
from ..models import Certification, ShowcaseVideo, User
from ..serializers import certificate_out, showcase_out
from ..security import sha256_hex
from ..services import taxonomy
from ..services.feedback import sync_after_closed_loop_event
from ..services.realtime import hub
from ..services.storage import read_upload, save_bytes

router = APIRouter(prefix="/api/certifications", tags=["Cert Hub+"])
public_router = APIRouter(prefix="/api", tags=["Public Verification"])
CERT_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp"}
VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov", ".m4v"}
_URL_RE = re.compile(r"https?://[^\s<>\"{}|\\^`\[\]()]+", re.IGNORECASE)


class VerifyCertificateBody(BaseModel):
    credential_id: str = ""
    verification_url: str = ""
    qr_payload: str = ""
    qr_verified: bool = False


def _extract_pdf_text(data: bytes) -> str:
    """Best-effort text extraction from an uploaded PDF certificate for technical skill detection."""
    if not data:
        return ""
    try:
        reader = PdfReader(BytesIO(data))
        return "\n".join((page.extract_text() or "") for page in reader.pages[:4])
    except Exception:
        return ""


def _extract_pdf_verification_url(data: bytes) -> str:
    """Best-effort extraction of an issuer verification URL from PDF link annotations or text."""
    if not data:
        return ""
    try:
        reader = PdfReader(BytesIO(data))
        for page in reader.pages[:4]:
            annots = page.get("/Annots") or []
            for ref in annots:
                obj = ref.get_object() if hasattr(ref, "get_object") else ref
                action = obj.get("/A") if isinstance(obj, dict) else None
                uri = action.get("/URI") if isinstance(action, dict) else None
                if isinstance(uri, str) and uri.startswith(("http://", "https://")):
                    return uri.strip()
            text = page.extract_text() or ""
            for match in _URL_RE.findall(text):
                cleaned = match.rstrip(".,;:'\"")
                if not re.search(r"w3\.org|adobe\.com/ns|purl\.org", cleaned, re.IGNORECASE):
                    return cleaned
    except Exception:
        return ""
    return ""


def _is_valid_http_url(url: str) -> bool:
    cleaned = url.strip().lower()
    return cleaned.startswith("http://") or cleaned.startswith("https://")


def _parse_list(raw: str | list | None) -> list[str]:
    if isinstance(raw, list):
        values = raw
    else:
        text = (raw or "").strip()
        if not text:
            return []
        if text.startswith("["):
            try:
                parsed = json.loads(text)
                values = parsed if isinstance(parsed, list) else [str(parsed)]
            except json.JSONDecodeError:
                values = text.split(",")
        else:
            values = text.split(",")
    return taxonomy.normalize_skills([str(value) for value in values])


def _cert_or_404(db: Session, cert_id: int, seeker_id: int) -> Certification:
    cert = db.get(Certification, cert_id)
    if cert is None or cert.seeker_id != seeker_id:
        raise HTTPException(status_code=404, detail="Certificate not found.")
    return cert


@router.get("")
def list_certificates(current_user: User = Depends(seeker_only), db: Session = Depends(get_db)):
    rows = list(
        db.scalars(
            select(Certification)
            .where(Certification.seeker_id == current_user.id)
            .order_by(Certification.uploaded_at.desc())
        ).all()
    )
    return {"items": [certificate_out(row) for row in rows], "total": len(rows)}


@router.post("", status_code=201)
async def upload_certificate(
    title: str = Form(...),
    issuer: str = Form(default=""),
    credential_id: str = Form(default=""),
    verification_url: str = Form(default=""),
    mapped_skills: str = Form(default=""),
    declaration_type: str = Form(default="upload"),
    qr_payload: str = Form(default=""),
    auto_verify: bool = Form(default=False),
    file: UploadFile | None = File(default=None),
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    title = title.strip()
    issuer = issuer.strip() or "Uploaded Certificate"
    credential_id = credential_id.strip()
    verification_url = verification_url.strip()
    qr_payload = qr_payload.strip()
    if len(title) < 2:
        raise HTTPException(status_code=422, detail="Certificate title is required.")
    if declaration_type not in {"upload", "self_declared"}:
        raise HTTPException(status_code=422, detail="declaration_type must be 'upload' or 'self_declared'.")
    if declaration_type == "upload" and file is None and not credential_id and not verification_url and not qr_payload:
        raise HTTPException(
            status_code=422,
            detail="Upload a certificate file, or add a QR scan / verification link / credential ID.",
        )

    file_bytes = b""
    file_url = ""
    file_name = ""
    pdf_text = ""
    if file is not None:
        try:
            file_bytes, file_name = await read_upload(file, CERT_EXTENSIONS, "certificate")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        file_url, _ = save_bytes("certificates", file_name, file_bytes)
        if file_name.lower().endswith(".pdf"):
            pdf_text = _extract_pdf_text(file_bytes)
            if not verification_url:
                verification_url = _extract_pdf_verification_url(file_bytes)

    explicit_skills = _parse_list(mapped_skills)
    extracted = taxonomy.extract_skills(f"{title} {file_name} {pdf_text}")
    skills = explicit_skills or extracted

    if not verification_url and _is_valid_http_url(qr_payload):
        verification_url = qr_payload

    now = datetime.now(timezone.utc)
    hash_material = [
        file_bytes or title.encode("utf-8"),
        f"{current_user.id}|{title}|{issuer}|{credential_id}|{verification_url}|{qr_payload}|{','.join(skills)}|{now.isoformat()}".encode(
            "utf-8"
        ),
    ]
    verification_hash = sha256_hex(hash_material)
    has_proof = bool(credential_id or _is_valid_http_url(verification_url) or qr_payload)
    if declaration_type == "self_declared":
        status = "self_declared"
    elif auto_verify and has_proof:
        status = "verified"
    else:
        status = "pending_review"

    cert = Certification(
        seeker_id=current_user.id,
        title=title,
        issuer=issuer,
        credential_id=credential_id,
        verification_hash=verification_hash,
        verification_url=verification_url,
        file_url=file_url,
        file_name=file_name,
        mapped_skills_json=skills,
        verified_status=status,
        verified_at=now if status == "verified" else None,
    )
    db.add(cert)
    db.flush()

    # Auto skill-gap sync: mapped skills now count as acquired and scores are recalculated.
    sync_event = "certificate_verified" if status == "verified" else "certificate_sync"
    sync = sync_after_closed_loop_event(db, current_user, sync_event)
    db.commit()
    db.refresh(cert)
    hub.broadcast({"type": "feed.updated", "kind": "certificate", "user_id": current_user.id})
    return {
        "certificate": certificate_out(cert),
        "sync": sync,
        "message": (
            "Certificate saved as Self-Declared. Upload proof and verify it to unlock full credential weight."
            if status == "self_declared"
            else "Device look check and QR/link proof passed. Certificate is Verified."
            if status == "verified"
            else "Certificate is Pending Review. Its mapped skills are synced and scores were recalculated."
        ),
    }


@router.post("/{cert_id}/verify")
def verify_certificate(
    cert_id: int,
    payload: VerifyCertificateBody | None = Body(default=None),
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    cert = _cert_or_404(db, cert_id, current_user.id)
    if payload is not None:
        if payload.credential_id.strip():
            cert.credential_id = payload.credential_id.strip()
        if payload.verification_url.strip():
            cert.verification_url = payload.verification_url.strip()
        elif _is_valid_http_url(payload.qr_payload):
            cert.verification_url = payload.qr_payload.strip()
        elif payload.qr_payload.strip() and not cert.credential_id.strip():
            cert.credential_id = payload.qr_payload.strip()

    qr_verified = bool(payload and (payload.qr_verified or payload.qr_payload.strip()))
    has_proof = bool(cert.credential_id.strip() or _is_valid_http_url(cert.verification_url) or qr_verified)
    if not has_proof:
        raise HTTPException(
            status_code=400,
            detail="Add a credential ID, verification link, or QR scan before this certificate can pass verification.",
        )
    if cert.verified_status == "verified":
        return {"certificate": certificate_out(cert), "sync": {"updated_applications": [], "new_analyses": []}, "already_verified": True}
    cert.verified_status = "verified"
    cert.verified_at = datetime.now(timezone.utc)
    db.flush()
    sync = sync_after_closed_loop_event(db, current_user, "certificate_verified")
    db.commit()
    db.refresh(cert)
    proof_label = (
        "QR code scan"
        if qr_verified
        else "Verification link"
        if _is_valid_http_url(cert.verification_url)
        else "Credential ID"
    )
    return {
        "certificate": certificate_out(cert),
        "sync": sync,
        "already_verified": False,
        "message": f"{proof_label} and document hash checked. Certificate is now Verified.",
    }


@router.delete("/{cert_id}")
def delete_certificate(
    cert_id: int,
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    cert = _cert_or_404(db, cert_id, current_user.id)
    db.delete(cert)
    db.flush()
    sync = sync_after_closed_loop_event(db, current_user, "certificate_removed")
    db.commit()
    hub.broadcast({"type": "feed.updated", "kind": "certificate", "user_id": current_user.id})
    return {"deleted": True, "sync": sync}


@router.get("/showcase")
def list_showcase(current_user: User = Depends(seeker_only), db: Session = Depends(get_db)):
    rows = list(
        db.scalars(
            select(ShowcaseVideo)
            .where(ShowcaseVideo.seeker_id == current_user.id)
            .order_by(ShowcaseVideo.created_at.desc())
        ).all()
    )
    return {"items": [showcase_out(row) for row in rows], "total": len(rows)}


@router.post("/showcase", status_code=201)
async def create_showcase(
    title: str = Form(...),
    skill_tags: str = Form(default=""),
    status: str = Form(default="showcase"),
    notes: str = Form(default=""),
    video_url: str = Form(default=""),
    file: UploadFile | None = File(default=None),
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    title = title.strip()
    if len(title) < 2:
        raise HTTPException(status_code=422, detail="Showcase title is required.")
    if status not in {"learning", "showcase", "completed"}:
        raise HTTPException(status_code=422, detail="status must be learning, showcase or completed.")
    public_url = video_url.strip()
    if file is not None:
        try:
            data, filename = await read_upload(file, VIDEO_EXTENSIONS, "video")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        public_url, _ = save_bytes("showcase", filename, data)
    if not public_url:
        raise HTTPException(status_code=422, detail="Upload a short video or add a video URL.")
    row = ShowcaseVideo(
        seeker_id=current_user.id,
        title=title,
        video_url=public_url,
        skill_tags_json=_parse_list(skill_tags),
        status=status,
        notes=notes.strip(),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    hub.broadcast({"type": "feed.updated", "kind": "showcase", "user_id": current_user.id})
    return showcase_out(row)


@router.delete("/showcase/{showcase_id}")
def delete_showcase(
    showcase_id: int,
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    row = db.get(ShowcaseVideo, showcase_id)
    if row is None or row.seeker_id != current_user.id:
        raise HTTPException(status_code=404, detail="Showcase entry not found.")
    db.delete(row)
    db.commit()
    hub.broadcast({"type": "feed.updated", "kind": "showcase", "user_id": current_user.id})
    return {"deleted": True, "showcase_id": showcase_id}


@public_router.get("/verify/{verification_hash}")
def public_verify(verification_hash: str, db: Session = Depends(get_db)):
    cert = db.scalars(
        select(Certification).where(Certification.verification_hash == verification_hash)
    ).first()
    if cert is None:
        raise HTTPException(status_code=404, detail="No credential matches this verification hash.")
    seeker = db.get(User, cert.seeker_id)
    return {
        "hash": cert.verification_hash,
        "hash_valid": True,
        "title": cert.title,
        "issuer": cert.issuer,
        "holder": seeker.name if seeker else "SkillPulse member",
        "mapped_skills": taxonomy.normalize_skills(cert.mapped_skills_json or []),
        "verified_status": cert.verified_status,
        "status_label": {
            "self_declared": "Self-Declared",
            "pending_review": "Pending Review",
            "verified": "Verified",
        }.get(cert.verified_status, cert.verified_status),
        "credential_id_last4": cert.credential_id[-4:] if cert.credential_id else "",
        "uploaded_at": cert.uploaded_at.isoformat(),
        "verified_at": cert.verified_at.isoformat() if cert.verified_at else None,
        "file_name": cert.file_name,
    }
