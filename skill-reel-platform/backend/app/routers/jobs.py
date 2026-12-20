from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user, provider_only, seeker_only
from ..models import Application, Job, ProviderProfile, Reel, RejectionLog, SeekerProfile, User
from ..schemas import ApplicationStatusRequest, JobCreateRequest, JobUpdateRequest
from ..serializers import (
    application_out,
    job_out,
    rejection_out,
    seeker_candidate_out,
    user_out,
)
from ..services import taxonomy
from ..services.embeddings import embed
from ..services.feedback import recalculate_application, snapshot_analysis
from ..services.matcher import build_job_corpus, compute_match

router = APIRouter(tags=["Jobs & Applications"])


def _get_job_or_404(db: Session, job_id: int) -> Job:
    job = db.get(Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    return job


def _get_owned_job(db: Session, job_id: int, provider: User) -> Job:
    job = _get_job_or_404(db, job_id)
    if job.provider_id != provider.id:
        raise HTTPException(status_code=403, detail="You can only manage jobs posted by your company.")
    return job


def _refresh_job_vector(db: Session, job: Job) -> None:
    provider = db.get(ProviderProfile, job.provider_id)
    job.job_vector = embed(build_job_corpus(job, provider.company_name if provider else ""))


@router.get("/api/jobs")
def list_jobs(
    q: str = Query(default="", max_length=200),
    domain: str = Query(default="", max_length=80),
    provider_id: int | None = Query(default=None),
    mine: bool = Query(default=False),
    active_only: bool = Query(default=True),
    sort: str = Query(default="match"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = select(Job)
    if active_only:
        query = query.where(Job.is_active.is_(True))
    if provider_id is not None:
        query = query.where(Job.provider_id == provider_id)
    if mine:
        if current_user.role != "job_provider":
            raise HTTPException(status_code=403, detail="Only provider accounts can list their own jobs.")
        query = query.where(Job.provider_id == current_user.id)
    if domain:
        query = query.where(Job.domain_tag == domain)

    jobs = list(db.scalars(query.order_by(Job.created_at.desc())).all())
    rows: list[dict] = []
    needle = q.strip().lower()
    for job in jobs:
        provider = db.get(ProviderProfile, job.provider_id)
        if needle:
            haystack = " ".join(
                [
                    job.title,
                    job.description,
                    job.domain_tag,
                    " ".join(taxonomy.normalize_skills(job.required_skills_json or [])),
                    " ".join(taxonomy.normalize_skills(job.preferred_skills_json or [])),
                    provider.company_name if provider else "",
                ]
            ).lower()
            if needle not in haystack:
                continue
        rows.append(job_out(db, job, current_user if current_user.role == "job_seeker" else None))

    if current_user.role == "job_seeker" and sort == "match":
        rows.sort(key=lambda row: row["match_score"] or 0.0, reverse=True)
    db.commit()  # persist refreshed vectors from lazy matching
    return {"items": rows, "total": len(rows)}


@router.post("/api/jobs", status_code=201)
def create_job(
    payload: JobCreateRequest,
    current_user: User = Depends(provider_only),
    db: Session = Depends(get_db),
):
    required = taxonomy.normalize_skills(payload.required_skills)
    if not required:
        raise HTTPException(status_code=422, detail="Add at least one valid required skill.")
    preferred = [skill for skill in taxonomy.normalize_skills(payload.preferred_skills) if skill not in required]
    job = Job(
        provider_id=current_user.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        domain_tag=payload.domain_tag.strip(),
        required_skills_json=required,
        preferred_skills_json=preferred,
        experience_level=payload.experience_level.strip(),
        location=payload.location.strip(),
        employment_type=payload.employment_type.strip(),
    )
    db.add(job)
    db.flush()
    _refresh_job_vector(db, job)
    db.commit()
    db.refresh(job)
    return job_out(db, job)


@router.get("/api/jobs/{job_id}")
def get_job(
    job_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = _get_job_or_404(db, job_id)
    result = job_out(db, job, current_user if current_user.role == "job_seeker" else None)
    db.commit()
    return result


@router.patch("/api/jobs/{job_id}")
def update_job(
    job_id: int,
    payload: JobUpdateRequest,
    current_user: User = Depends(provider_only),
    db: Session = Depends(get_db),
):
    job = _get_owned_job(db, job_id, current_user)
    data = payload.model_dump(exclude_unset=True)
    vector_changed = False
    for field in ["title", "description", "domain_tag", "experience_level", "location", "employment_type"]:
        if field in data and data[field] is not None:
            setattr(job, field, data[field].strip())
            vector_changed = True
    if "required_skills" in data and data["required_skills"] is not None:
        required = taxonomy.normalize_skills(data["required_skills"])
        if not required:
            raise HTTPException(status_code=422, detail="A job needs at least one valid required skill.")
        job.required_skills_json = required
        vector_changed = True
    if "preferred_skills" in data and data["preferred_skills"] is not None:
        preferred = taxonomy.normalize_skills(data["preferred_skills"])
        job.preferred_skills_json = [s for s in preferred if s not in job.required_skills_json]
        vector_changed = True
    if "is_active" in data and data["is_active"] is not None:
        job.is_active = bool(data["is_active"])
    if vector_changed:
        _refresh_job_vector(db, job)
        # Stored applicant scores must follow job requirement changes.
        for application in db.scalars(select(Application).where(Application.job_id == job.id)).all():
            recalculate_application(db, application)
    job.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(job)
    return job_out(db, job)


@router.delete("/api/jobs/{job_id}")
def close_job(
    job_id: int,
    current_user: User = Depends(provider_only),
    db: Session = Depends(get_db),
):
    job = _get_owned_job(db, job_id, current_user)
    job.is_active = False
    db.commit()
    return {"closed": True, "job_id": job.id}


@router.get("/api/jobs/{job_id}/applicants")
def list_applicants(
    job_id: int,
    current_user: User = Depends(provider_only),
    db: Session = Depends(get_db),
):
    job = _get_owned_job(db, job_id, current_user)
    apps = list(
        db.scalars(select(Application).where(Application.job_id == job.id).order_by(Application.match_score.desc())).all()
    )
    rows: list[dict] = []
    for application in apps:
        candidate_user = db.get(User, application.seeker_id)
        row = application_out(db, application, include_job=False)
        row["candidate"] = seeker_candidate_out(db, candidate_user) if candidate_user else None
        break_rows = row.get("score_breakdown") or {}
        row["read_only_breakdown"] = {
            "hard_skills": break_rows.get("components", {}).get("hard_skills", {}).get("weighted", 0),
            "semantic": break_rows.get("components", {}).get("semantic", {}).get("weighted", 0),
            "credentials": break_rows.get("components", {}).get("verified_credentials", {}).get("weighted", 0),
            "rejection_loop": break_rows.get("components", {}).get("rejection_loop", {}).get("weighted", 0),
        }
        rows.append(row)
    return {
        "job": job_out(db, job),
        "applicants": rows,
        "total": len(rows),
        "note": "Match % is read-only for providers. The AI Resume & Skill Gap Engine is seeker-only.",
    }


@router.patch("/api/jobs/{job_id}/applicants/{application_id}")
def update_applicant_status(
    job_id: int,
    application_id: int,
    payload: ApplicationStatusRequest,
    current_user: User = Depends(provider_only),
    db: Session = Depends(get_db),
):
    job = _get_owned_job(db, job_id, current_user)
    application = db.get(Application, application_id)
    if application is None or application.job_id != job.id:
        raise HTTPException(status_code=404, detail="Application not found for this job.")
    application.status = payload.status
    application.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(application)
    return application_out(db, application, include_job=False)


@router.post("/api/jobs/{job_id}/apply")
def apply_to_job(
    job_id: int,
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    job = _get_job_or_404(db, job_id)
    if not job.is_active:
        raise HTTPException(status_code=400, detail="This role is no longer accepting applications.")
    existing = db.scalars(
        select(Application).where(Application.job_id == job.id, Application.seeker_id == current_user.id)
    ).first()
    if existing:
        return {"application": application_out(db, existing), "already_applied": True}
    breakdown = compute_match(db, current_user, job)
    application = Application(
        job_id=job.id,
        seeker_id=current_user.id,
        match_score=breakdown["total"],
        score_breakdown_json=breakdown,
        status="quick_applied",
    )
    db.add(application)
    db.flush()
    snapshot_analysis(db, current_user, job, "quick_apply")
    db.commit()
    db.refresh(application)
    return {"application": application_out(db, application), "already_applied": False}


@router.get("/api/applications/me")
def my_applications(current_user: User = Depends(seeker_only), db: Session = Depends(get_db)):
    apps = list(
        db.scalars(
            select(Application)
            .where(Application.seeker_id == current_user.id)
            .order_by(Application.updated_at.desc())
        ).all()
    )
    rows: list[dict] = []
    for application in apps:
        row = application_out(db, application)
        rejection_log = db.scalars(
            select(RejectionLog)
            .where(RejectionLog.application_id == application.id)
            .order_by(RejectionLog.created_at.desc())
        ).first()
        row["rejection_logged"] = rejection_log is not None
        if rejection_log:
            row["latest_rejection"] = rejection_out(rejection_log, db.get(Job, application.job_id))
        rows.append(row)
    return {"items": rows, "total": len(rows), "profile": user_out(db, current_user)}
