"""Closed-loop persistence: snapshots, application refreshes and sync summaries."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AnalysisHistory, Application, Job, RejectionLog, SeekerProfile, User
from .matcher import WEIGHTS, compute_match


def snapshot_analysis(
    db: Session,
    seeker_user: User,
    job: Job,
    trigger: str = "manual",
    *,
    extra_skills: list[str] | None = None,
) -> tuple[AnalysisHistory, dict]:
    """Compute a fresh match and store an immutable history snapshot."""
    breakdown = compute_match(db, seeker_user, job, extra_skills=extra_skills)
    analysis = AnalysisHistory(
        seeker_id=seeker_user.id,
        job_id=job.id,
        trigger=trigger,
        match_score=breakdown["total"],
        hard_skill_score=breakdown["components"]["hard_skills"]["score"],
        semantic_score=breakdown["components"]["semantic"]["score"],
        cert_score=breakdown["components"]["verified_credentials"]["score"],
        rejection_adjustment_score=breakdown["components"]["rejection_loop"]["score"],
        matched_skills_json=breakdown["matched_skills"],
        missing_skills_json=breakdown["missing_skills"],
        score_breakdown_json=breakdown,
        ai_recommendations=breakdown.get("recommendations", []),
        formula_snapshot_json={
            "weights": dict(WEIGHTS),
            "formula": breakdown["formula"],
            "vector_source": breakdown["components"]["semantic"]["vector_source"],
            "cold_start": breakdown["cold_start"],
            "cold_start_basis": breakdown["cold_start_basis"],
        },
    )
    db.add(analysis)
    db.flush()
    return analysis, breakdown


def recalculate_application(db: Session, application: Application) -> dict:
    seeker_user = db.get(User, application.seeker_id)
    job = db.get(Job, application.job_id)
    if not seeker_user or not job:
        return {}
    breakdown = compute_match(db, seeker_user, job, include_roadmap=False)
    application.match_score = breakdown["total"]
    application.score_breakdown_json = breakdown
    return breakdown


def tracked_job_ids(db: Session, seeker_id: int) -> list[int]:
    """Jobs the seeker already analyzed or applied to, newest first."""
    ids: list[int] = []
    analyses = db.scalars(
        select(AnalysisHistory.job_id)
        .where(AnalysisHistory.seeker_id == seeker_id)
        .order_by(AnalysisHistory.created_at.desc(), AnalysisHistory.id.desc())
    ).all()
    apps = db.scalars(
        select(Application.job_id)
        .where(Application.seeker_id == seeker_id)
        .order_by(Application.applied_at.desc())
    ).all()
    for job_id in list(analyses) + list(apps):
        if job_id not in ids:
            ids.append(job_id)
    return ids


def sync_after_closed_loop_event(
    db: Session,
    seeker_user: User,
    trigger: str,
    *,
    job_ids: list[int] | None = None,
) -> dict:
    """Recompute stored applications and append fresh analysis snapshots for tracked jobs."""
    seeker = db.get(SeekerProfile, seeker_user.id)
    if seeker is None:
        return {"updated_applications": [], "new_analyses": []}
    # Each recomputation below also refreshes the stored seeker vector.
    apps = list(db.scalars(select(Application).where(Application.seeker_id == seeker_user.id)).all())
    updated_apps: list[dict] = []
    for application in apps:
        breakdown = recalculate_application(db, application)
        updated_apps.append(
            {
                "application_id": application.id,
                "job_id": application.job_id,
                "status": application.status,
                "match_score": _safe_total(breakdown),
            }
        )

    target_ids = list(job_ids) if job_ids is not None else tracked_job_ids(db, seeker_user.id)
    new_analyses: list[dict] = []
    for job_id in target_ids:
        job = db.get(Job, job_id)
        if not job:
            continue
        analysis, breakdown = snapshot_analysis(db, seeker_user, job, trigger)
        new_analyses.append(
            {
                "analysis_id": analysis.id,
                "job_id": job.id,
                "job_title": job.title,
                "match_score": breakdown["total"],
                "trigger": trigger,
            }
        )
    db.flush()
    return {"updated_applications": updated_apps, "new_analyses": new_analyses}


def _safe_total(breakdown: dict) -> float:
    return float(breakdown.get("total", 0.0)) if breakdown else 0.0


def explain_log_tags(job: Job, tags: list[str]) -> list[dict]:
    """Static tag explanation used when storing a rejection log."""
    from . import taxonomy
    from .matcher import FEEDBACK_PENALTY

    required = set(taxonomy.normalize_skills(job.required_skills_json))
    preferred = set(taxonomy.normalize_skills(job.preferred_skills_json))
    job_skills = required | preferred
    rows: list[dict] = []
    for tag in tags:
        mapped = taxonomy.skills_for_rejection_tag(tag)
        relevant = [skill for skill in mapped if skill in job_skills]
        rows.append(
            {
                "tag": tag,
                "mapped_skills": mapped,
                "relevant_to_job": bool(relevant),
                "relevant_skills": relevant,
                "delta_when_unresolved": -FEEDBACK_PENALTY if relevant else 0.0,
                "recovery_hint": "Upload and verify a certificate mapped to a relevant skill to recover up to +0.25.",
            }
        )
    return rows


def roadmap_for_seeker(db: Session, seeker_user: User) -> list[dict]:
    """Build a consolidated roadmap from the latest rejection logs and top-ranked open jobs."""
    latest_logs = list(
        db.scalars(
            select(RejectionLog)
            .where(RejectionLog.seeker_id == seeker_user.id)
            .order_by(RejectionLog.created_at.desc(), RejectionLog.id.desc())
            .limit(5)
        ).all()
    )
    latest_analysis = db.scalars(
        select(AnalysisHistory)
        .where(AnalysisHistory.seeker_id == seeker_user.id)
        .order_by(AnalysisHistory.created_at.desc(), AnalysisHistory.id.desc())
        .limit(1)
    ).first()
    if latest_logs and latest_logs[0].updated_roadmap_json:
        return latest_logs[0].updated_roadmap_json
    if latest_analysis:
        return latest_analysis.ai_recommendations or []
    return []
