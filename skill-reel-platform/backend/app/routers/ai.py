from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import seeker_only
from ..models import (
    AnalysisHistory,
    Application,
    Job,
    ProviderProfile,
    RejectionLog,
    SeekerProfile,
    User,
)
from ..schemas import AnalyzeRequest, RejectionCreateRequest, WhatIfRequest
from ..serializers import analysis_out, application_out, rejection_out, user_out
from ..services import taxonomy
from ..services.feedback import (
    explain_log_tags,
    recalculate_application,
    roadmap_for_seeker,
    snapshot_analysis,
    sync_after_closed_loop_event,
    tracked_job_ids,
)
from ..services.matcher import compute_match, domain_ranker
from ..services.parser import extract_resume_text, resume_snippet
from ..services.storage import read_upload, save_bytes

router = APIRouter(prefix="/api/ai", tags=["Seeker AI Engine (Seeker-only RBAC)"])


def _analysis_payload(db: Session, row: AnalysisHistory) -> dict:
    job = db.get(Job, row.job_id)
    provider = db.get(ProviderProfile, job.provider_id) if job else None
    company = None
    if provider:
        company = {
            "company_name": provider.company_name,
            "is_verified": provider.is_verified,
        }
    return analysis_out(row, job, company)


def _latest_analysis(db: Session, seeker_id: int, job_id: int | None = None) -> AnalysisHistory | None:
    query = select(AnalysisHistory).where(AnalysisHistory.seeker_id == seeker_id)
    if job_id is not None:
        query = query.where(AnalysisHistory.job_id == job_id)
    return db.scalars(query.order_by(AnalysisHistory.created_at.desc(), AnalysisHistory.id.desc())).first()


@router.get("/history")
def analysis_history(
    job_id: int | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    query = select(AnalysisHistory).where(AnalysisHistory.seeker_id == current_user.id)
    if job_id is not None:
        query = query.where(AnalysisHistory.job_id == job_id)
    rows = list(
        db.scalars(query.order_by(AnalysisHistory.created_at.desc(), AnalysisHistory.id.desc()).limit(limit)).all()
    )
    total = len(
        db.scalars(select(AnalysisHistory.id).where(AnalysisHistory.seeker_id == current_user.id)).all()
    )
    return {"items": [_analysis_payload(db, row) for row in rows], "total": total}


@router.get("/latest")
def latest_analysis(
    job_id: int | None = Query(default=None),
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    row = _latest_analysis(db, current_user.id, job_id)
    if row is None:
        return {"analysis": None}
    return {"analysis": _analysis_payload(db, row)}


@router.post("/analyze")
def analyze_job(
    payload: AnalyzeRequest,
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    job = db.get(Job, payload.job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    row, _ = snapshot_analysis(db, current_user, job, "manual")
    db.commit()
    db.refresh(row)
    return {"analysis": _analysis_payload(db, row)}


@router.post("/resume")
async def upload_resume(
    file: UploadFile = File(...),
    job_id: int | None = Form(default=None),
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    seeker = db.get(SeekerProfile, current_user.id)
    if seeker is None:
        raise HTTPException(status_code=404, detail="Seeker profile not found.")
    allowed = {".pdf", ".docx", ".txt", ".md"}
    try:
        data, filename = await read_upload(file, allowed, "resume")
        text = extract_resume_text(filename, data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    public_url, _ = save_bytes("resumes", filename, data)
    parsed = taxonomy.extract_skills(text)
    seeker.resume_url = public_url
    seeker.resume_text = text
    seeker.skills_json = taxonomy.normalize_skills(list(seeker.skills_json or []) + parsed)
    db.flush()

    target_ids = tracked_job_ids(db, current_user.id)
    if job_id is not None:
        job = db.get(Job, job_id)
        if job is None:
            raise HTTPException(status_code=404, detail="Selected target job not found.")
        target_ids = [job.id] + [item for item in target_ids if item != job.id]
    sync = (
        sync_after_closed_loop_event(db, current_user, "resume_upload", job_ids=target_ids)
        if target_ids
        else {"updated_applications": [], "new_analyses": []}
    )
    db.commit()
    db.refresh(current_user)
    latest = _latest_analysis(db, current_user.id, job_id) if job_id is not None else None
    return {
        "filename": filename,
        "resume_url": public_url,
        "resume_preview": resume_snippet(text, 1200),
        "parsed_skills": parsed,
        "all_skills": [skill for skill in user_out(db, current_user)["seeker_profile"]["skills"]],
        "sync": sync,
        "analysis": _analysis_payload(db, latest) if latest else None,
        "domain_ranker": domain_ranker(db, current_user),
        "user": user_out(db, current_user),
    }


@router.get("/domain-ranker")
def get_domain_ranker(current_user: User = Depends(seeker_only), db: Session = Depends(get_db)):
    try:
        result = domain_ranker(db, current_user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    db.commit()
    return result


@router.post("/what-if")
def what_if(
    payload: WhatIfRequest,
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    job = db.get(Job, payload.job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    extra = taxonomy.normalize_skills(payload.extra_skills)
    before = compute_match(db, current_user, job, extra_skills=[])
    after = compute_match(db, current_user, job, extra_skills=extra)
    return {
        "job_id": job.id,
        "job_title": job.title,
        "extra_skills": extra,
        "before": {"total": before["total"], "breakdown": before},
        "after": {"total": after["total"], "breakdown": after},
        "delta": round(after["total"] - before["total"], 1),
        "persisted": False,
    }


@router.post("/rejections", status_code=201)
def log_rejection(
    payload: RejectionCreateRequest,
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    tag_lookup = {tag.upper(): tag for tag in taxonomy.rejection_tags()}
    tags: list[str] = []
    for raw in payload.tags:
        canonical = tag_lookup.get(str(raw).strip().upper())
        if canonical and canonical not in tags:
            tags.append(canonical)
    if not tags:
        raise HTTPException(
            status_code=422,
            detail=f"Pick at least one structured rejection tag: {', '.join(taxonomy.rejection_tags())}.",
        )

    application: Application | None = None
    if payload.application_id is not None:
        application = db.get(Application, payload.application_id)
        if application is None or application.seeker_id != current_user.id:
            raise HTTPException(status_code=404, detail="Application not found.")
    job: Job | None = None
    if application is not None:
        job = db.get(Job, application.job_id)
    elif payload.job_id is not None:
        job = db.get(Job, payload.job_id)
    if job is None:
        raise HTTPException(status_code=422, detail="Select an application or a target job for this rejection.")
    if application is None:
        application = db.scalars(
            select(Application).where(Application.job_id == job.id, Application.seeker_id == current_user.id)
        ).first()

    provider = db.get(ProviderProfile, job.provider_id)
    company_name = payload.company_name.strip() or (provider.company_name if provider else "Interview panel")
    if application is not None:
        application.status = "rejected"
        application.updated_at = datetime.now(timezone.utc)

    log = RejectionLog(
        seeker_id=current_user.id,
        application_id=application.id if application else None,
        job_id=job.id,
        company_name=company_name,
        rejection_tags_json=tags,
        notes=payload.notes.strip(),
    )
    db.add(log)
    db.flush()

    # A new snapshot includes this rejection in its feedback component and roadmap.
    analysis, breakdown = snapshot_analysis(db, current_user, job, "rejection_feedback")
    feedback = breakdown["components"]["rejection_loop"]
    log.analysis_id = analysis.id
    log.weight_adjustments_json = {
        "model": "neutral 0.50; -0.18 per unresolved relevant tag; +0.25*factor per certificate recovery",
        "baseline": feedback["baseline"],
        "raw_delta": feedback["raw_delta"],
        "effective_adjustment": feedback["score"],
        "weighted_points": feedback["weighted"],
        "max_weighted_points": 10.0,
        "tag_impacts": explain_log_tags(job, tags),
        "penalties": feedback["penalties"],
        "recoveries": feedback["recoveries"],
    }
    log.updated_roadmap_json = breakdown["roadmap"]

    # Recalculate every stored application, including the rejected one.
    updated_apps: list[dict] = []
    for item in db.scalars(select(Application).where(Application.seeker_id == current_user.id)).all():
        new_breakdown = recalculate_application(db, item)
        updated_apps.append(
            {
                "application_id": item.id,
                "job_id": item.job_id,
                "status": item.status,
                "match_score": new_breakdown.get("total", 0.0),
            }
        )
    db.commit()
    db.refresh(log)
    db.refresh(analysis)
    if application is not None:
        db.refresh(application)

    return {
        "log": rejection_out(log, job),
        "analysis": _analysis_payload(db, analysis),
        "application": application_out(db, application) if application else None,
        "updated_applications": updated_apps,
    }


@router.get("/rejections")
def list_rejections(current_user: User = Depends(seeker_only), db: Session = Depends(get_db)):
    logs = list(
        db.scalars(
            select(RejectionLog)
            .where(RejectionLog.seeker_id == current_user.id)
            .order_by(RejectionLog.created_at.desc(), RejectionLog.id.desc())
        ).all()
    )
    return {
        "items": [rejection_out(row, db.get(Job, row.job_id) if row.job_id else None) for row in logs],
        "total": len(logs),
        "roadmap": roadmap_for_seeker(db, current_user),
    }


@router.get("/roadmap")
def get_roadmap(current_user: User = Depends(seeker_only), db: Session = Depends(get_db)):
    return {"roadmap": roadmap_for_seeker(db, current_user)}
