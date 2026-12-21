import base64
from datetime import datetime, timezone
import mimetypes
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import IS_VERCEL, settings
from ..database import get_db
from ..deps import get_current_user, provider_only, seeker_only
from ..models import (
    Application,
    Job,
    ProviderProfile,
    Reel,
    ReelInteraction,
    SeekerProfile,
    User,
    UserInterest,
)
from ..schemas import ProfileUpdateRequest
from ..serializers import user_out
from ..services import taxonomy
from ..services.feedback import sync_after_closed_loop_event, tracked_job_ids
from ..services.storage import read_upload, save_bytes

router = APIRouter(prefix="/api/profile", tags=["Profiles"])
AVATAR_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".avif"}
MAX_PROFILE_IMAGE_MB = 25


def _set_interests(db: Session, user_id: int, values: list[str]) -> list[str]:
    allowed = set(taxonomy.domains())
    cleaned: list[str] = []
    for value in values:
        if value in allowed and value not in cleaned:
            cleaned.append(value)
    for row in db.scalars(select(UserInterest).where(UserInterest.user_id == user_id)).all():
        db.delete(row)
    db.flush()
    for domain in cleaned:
        db.add(UserInterest(user_id=user_id, domain_tag=domain))
    return cleaned


@router.get("/me")
def get_my_profile(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return user_out(db, current_user)


@router.patch("/me")
def update_my_profile(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = payload.model_dump(exclude_unset=True)
    common_fields = ["name", "phone", "avatar_url", "cover_url", "headline", "bio"]
    for field in common_fields:
        if field in data and data[field] is not None:
            setattr(current_user, field, data[field].strip() if isinstance(data[field], str) else data[field])

    interests_changed = False
    if "interests" in data and data["interests"] is not None:
        _set_interests(db, current_user.id, data["interests"])
        interests_changed = True

    skill_fields_changed = False
    if current_user.role == "job_seeker":
        seeker = db.get(SeekerProfile, current_user.id)
        if seeker is None:
            raise HTTPException(status_code=404, detail="Seeker profile not found.")
        for field in ["college", "degree", "grad_year", "portfolio_url", "github_url"]:
            if field in data and data[field] is not None:
                setattr(seeker, field, data[field].strip() if isinstance(data[field], str) else data[field])
        if "skills" in data and data["skills"] is not None:
            seeker.skills_json = taxonomy.normalize_skills(data["skills"])
            skill_fields_changed = True
        db.flush()
        # Refresh vectors and live application scores; add snapshots only when inputs changed.
        trigger_jobs = tracked_job_ids(db, current_user.id) if (skill_fields_changed or interests_changed) else []
        sync_after_closed_loop_event(db, current_user, "profile_update", job_ids=trigger_jobs)
    else:
        provider = db.get(ProviderProfile, current_user.id)
        if provider is None:
            raise HTTPException(status_code=404, detail="Provider profile not found.")
        for field in ["company_name", "industry", "website_url", "company_size", "location"]:
            if field in data and data[field] is not None:
                setattr(provider, field, data[field].strip() if isinstance(data[field], str) else data[field])
        db.flush()

    db.commit()
    db.refresh(current_user)
    return user_out(db, current_user)


async def _save_profile_image(file: UploadFile, folder: str, max_mb: int) -> str:
    """Validate and save a profile image upload, using Vercel Blob CDN when available."""
    try:
        data, filename = await read_upload(file, AVATAR_EXTENSIONS, "image")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if len(data) > max_mb * 1024 * 1024:
        raise HTTPException(status_code=400, detail=f"Image is larger than {max_mb} MB.")
    if settings.blob_read_write_token.strip():
        public_url, _ = save_bytes(folder, filename, data)
        if public_url.startswith("http"):
            return public_url
    if IS_VERCEL and len(data) <= 3_500_000:
        suffix = Path(filename).suffix.lower()
        mime = mimetypes.types_map.get(suffix) or file.content_type or "image/jpeg"
        if not mime.startswith("image/"):
            mime = "image/jpeg"
        encoded = base64.b64encode(data).decode("ascii")
        return f"data:{mime};base64,{encoded}"
    public_url, _ = save_bytes(folder, filename, data)
    return public_url


@router.post("/avatar")
async def upload_avatar(
    file: UploadFile = File(...),
    preserve_cover_url: str = Form(default=""),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Store a profile photo and preserve any existing cover URL across stateless serverless containers."""
    new_avatar = await _save_profile_image(file, "avatars", MAX_PROFILE_IMAGE_MB)
    current_user.avatar_url = new_avatar
    preserved_cover = preserve_cover_url.strip()
    if preserved_cover and (not (current_user.cover_url or "").strip() or IS_VERCEL):
        current_user.cover_url = preserved_cover
    db.commit()
    db.refresh(current_user)
    return {"user": user_out(db, current_user)}


@router.post("/cover")
async def upload_cover(
    file: UploadFile = File(...),
    preserve_avatar_url: str = Form(default=""),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Store a background cover image and preserve any existing profile DP across stateless serverless containers."""
    new_cover = await _save_profile_image(file, "covers", MAX_PROFILE_IMAGE_MB)
    current_user.cover_url = new_cover
    preserved_avatar = preserve_avatar_url.strip()
    if preserved_avatar and (not (current_user.avatar_url or "").strip() or IS_VERCEL):
        current_user.avatar_url = preserved_avatar
    db.commit()
    db.refresh(current_user)
    return {"user": user_out(db, current_user)}


@router.post("/provider/verify")
def verify_company(current_user: User = Depends(provider_only), db: Session = Depends(get_db)):
    """Demo quality gate: simulates a business verification check for a provider account."""
    provider = db.get(ProviderProfile, current_user.id)
    if provider is None:
        raise HTTPException(status_code=404, detail="Provider profile not found.")
    if not provider.company_name.strip():
        raise HTTPException(status_code=400, detail="Add a company name before requesting verification.")
    provider.is_verified = True
    provider.verified_at = datetime.now(timezone.utc)
    db.commit()
    return {"verified": True, "user": user_out(db, current_user)}


@router.get("/provider/analytics")
def provider_analytics(current_user: User = Depends(provider_only), db: Session = Depends(get_db)):
    reels = list(
        db.scalars(
            select(Reel).where(Reel.author_id == current_user.id).order_by(Reel.created_at.desc())
        ).all()
    )
    jobs = list(
        db.scalars(select(Job).where(Job.provider_id == current_user.id).order_by(Job.created_at.desc())).all()
    )
    per_reel: list[dict] = []
    total_likes = total_views = total_shares = total_comments = total_quick_applies = 0
    for reel in reels:
        quick_applies = db.scalar(
            select(func.count(Application.id)).where(Application.source_reel_id == reel.id)
        ) or 0
        comments = db.scalar(
            select(func.count(ReelInteraction.id)).where(
                ReelInteraction.reel_id == reel.id, ReelInteraction.comment_text.is_not(None)
            )
        ) or 0
        conversion = round((quick_applies / reel.views_count) * 100.0, 2) if reel.views_count else 0.0
        per_reel.append(
            {
                "reel_id": reel.id,
                "caption": reel.caption,
                "domain_tag": reel.domain_tag,
                "linked_job_id": reel.linked_job_id,
                "views": reel.views_count,
                "likes": reel.likes_count,
                "comments": comments,
                "shares": reel.shares_count,
                "quick_applies": quick_applies,
                "conversion_pct": conversion,
                "created_at": reel.created_at.isoformat(),
            }
        )
        total_likes += reel.likes_count
        total_views += reel.views_count
        total_shares += reel.shares_count
        total_comments += comments
        total_quick_applies += quick_applies

    job_rows: list[dict] = []
    stage_totals = {"quick_applied": 0, "shortlisted": 0, "interview": 0, "offer": 0, "rejected": 0}
    for job in jobs:
        apps = list(db.scalars(select(Application).where(Application.job_id == job.id)).all())
        stages = {key: 0 for key in stage_totals}
        scores: list[float] = []
        for application in apps:
            stages[application.status] = stages.get(application.status, 0) + 1
            scores.append(application.match_score)
            stage_totals[application.status] = stage_totals.get(application.status, 0) + 1
        job_rows.append(
            {
                "job_id": job.id,
                "title": job.title,
                "domain_tag": job.domain_tag,
                "is_active": job.is_active,
                "applicants": len(apps),
                "stages": stages,
                "avg_match_score": round(sum(scores) / len(scores), 1) if scores else 0.0,
            }
        )

    total_applicants = sum(row["applicants"] for row in job_rows)
    total_conversion = round((total_quick_applies / total_views) * 100.0, 2) if total_views else 0.0
    return {
        "totals": {
            "reels": len(reels),
            "jobs": len(jobs),
            "open_jobs": sum(1 for job in jobs if job.is_active),
            "views": total_views,
            "likes": total_likes,
            "comments": total_comments,
            "shares": total_shares,
            "quick_applies": total_quick_applies,
            "conversion_pct": total_conversion,
            "applicants": total_applicants,
            "avg_engagement_pct": round(((total_likes + total_comments + total_shares) / total_views) * 100.0, 2)
            if total_views
            else 0.0,
        },
        "funnel": stage_totals,
        "reels": per_reel,
        "jobs": job_rows,
    }
