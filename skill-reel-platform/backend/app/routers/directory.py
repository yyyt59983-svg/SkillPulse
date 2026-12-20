from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import Application, Certification, Job, ProviderProfile, Reel, SeekerProfile, User, UserSetting
from ..serializers import application_out, job_out, provider_summary, public_profile_out, seeker_candidate_out
from ..services import taxonomy

router = APIRouter(prefix="/api/directory", tags=["Search & Directory"])


@router.get("")
def directory(
    q: str = Query(default="", max_length=200),
    domain: str = Query(default="", max_length=80),
    high_match: bool = Query(default=False),
    verified: bool = Query(default=False),
    active_reels: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    needle = q.strip().lower()
    viewer_is_seeker = current_user.role == "job_seeker"

    # --- Companies (verified and unverified are both visible, but visually distinct) ---
    providers = list(db.scalars(select(ProviderProfile)).all())
    companies: list[dict] = []
    for profile in providers:
        owner = db.get(User, profile.user_id)
        if owner is None or owner.scheduled_delete_at is not None:
            continue
        summary = provider_summary(db, profile.user_id)
        if summary is None:
            continue
        provider_jobs = list(
            db.scalars(select(Job).where(Job.provider_id == profile.user_id, Job.is_active.is_(True))).all()
        )
        provider_reels = list(db.scalars(select(Reel).where(Reel.author_id == profile.user_id)).all())
        # Companies appear in the directory only after they share a role or a reel.
        if not provider_jobs and not provider_reels:
            continue
        domains = sorted({job.domain_tag for job in provider_jobs} | {reel.domain_tag for reel in provider_reels})
        if domain and domain not in domains:
            continue
        if verified and not profile.is_verified:
            continue
        if active_reels and not provider_reels:
            continue
        searchable = " ".join(
            [
                profile.company_name,
                profile.industry,
                profile.location,
                " ".join(job.title for job in provider_jobs),
            ]
        )
        for job in provider_jobs:
            searchable += " " + " ".join(taxonomy.normalize_skills(job.required_skills_json or []))
        if needle and needle not in searchable.lower():
            continue
        companies.append(
            {
                **summary,
                "open_roles": len(provider_jobs),
                "reels_count": len(provider_reels),
                "total_views": sum(reel.views_count for reel in provider_reels),
                "total_likes": sum(reel.likes_count for reel in provider_reels),
                "domains": domains,
                "top_domains": domains[:3],
            }
        )
    companies.sort(key=lambda row: (not row["is_verified"], -row["open_roles"], row["company_name"].lower()))

    # --- Open roles ---
    jobs = list(db.scalars(select(Job).where(Job.is_active.is_(True)).order_by(Job.created_at.desc())).all())
    job_rows: list[dict] = []
    for job in jobs:
        owner = db.get(User, job.provider_id)
        if owner is None or owner.scheduled_delete_at is not None:
            continue
        provider = db.get(ProviderProfile, job.provider_id)
        if domain and job.domain_tag != domain:
            continue
        if verified and not (provider and provider.is_verified):
            continue
        reels_count = db.scalar(select(func.count(Reel.id)).where(Reel.linked_job_id == job.id)) or 0
        if active_reels and reels_count == 0:
            continue
        if needle:
            haystack = " ".join(
                [
                    job.title,
                    job.description,
                    job.domain_tag,
                    job.location,
                    " ".join(taxonomy.normalize_skills(job.required_skills_json or [])),
                    " ".join(taxonomy.normalize_skills(job.preferred_skills_json or [])),
                    provider.company_name if provider else "",
                ]
            ).lower()
            if needle not in haystack:
                continue
        row = job_out(db, job, current_user if viewer_is_seeker else None)
        if high_match and viewer_is_seeker and (row["match_score"] or 0.0) < 75.0:
            continue
        job_rows.append(row)
    if viewer_is_seeker:
        job_rows.sort(key=lambda row: row["match_score"] or 0.0, reverse=True)

    # --- Candidate profiles: providers only. Seekers never get this list through the API. ---
    candidates: list[dict] = []
    if not viewer_is_seeker:
        seekers = list(db.scalars(select(User).where(User.role == "job_seeker", User.scheduled_delete_at.is_(None))).all())
        for user in seekers:
            profile = db.get(SeekerProfile, user.id)
            if profile is None:
                continue
            certs = list(db.scalars(select(Certification).where(Certification.seeker_id == user.id)).all())
            skills = set(taxonomy.normalize_skills(profile.skills_json or []))
            skills |= set(taxonomy.extract_skills(profile.resume_text or ""))
            for cert in certs:
                skills |= set(taxonomy.normalize_skills(cert.mapped_skills_json or []))
            candidate_out = seeker_candidate_out(db, user)
            if domain and domain not in candidate_out["interests"]:
                if not any(taxonomy.skill_domain(skill) == domain for skill in skills):
                    continue
            if needle:
                haystack = " ".join(
                    [
                        candidate_out["name"],
                        candidate_out["headline"],
                        candidate_out["college"],
                        candidate_out["degree"],
                        " ".join(sorted(skills)),
                        " ".join(candidate_out["interests"]),
                    ]
                ).lower()
                if needle not in haystack:
                    continue
            if verified and candidate_out["verified_certificates_count"] == 0:
                continue
            candidates.append(candidate_out)
        candidates.sort(key=lambda row: (-row["verified_certificates_count"], -len(row["skills"]), row["name"].lower()))

    # --- People: every visible profile (seekers and providers) for follow/message ---
    profiles: list[dict] = []
    for account in db.scalars(select(User).where(User.scheduled_delete_at.is_(None)).order_by(User.id.asc())).all():
        if account.id == current_user.id:
            continue
        pref = db.get(UserSetting, account.id)
        if pref is not None and not pref.profile_visible:
            continue
        if verified and not viewer_is_seeker:
            # Providers filter people by verified recruiters or seekers with verified certificates.
            provider_profile = db.get(ProviderProfile, account.id)
            seeker_profile = db.get(SeekerProfile, account.id)
            if account.role == "job_provider" and not (provider_profile and provider_profile.is_verified):
                continue
            if account.role == "job_seeker" and seeker_profile is None:
                continue
        card = public_profile_out(db, account, current_user.id)
        if domain:
            if account.role == "job_provider":
                provider_domains = set(
                    db.scalars(select(Job.domain_tag).where(Job.provider_id == account.id, Job.is_active.is_(True))).all()
                ) | set(db.scalars(select(Reel.domain_tag).where(Reel.author_id == account.id)).all())
                if domain not in provider_domains:
                    continue
            else:
                interests = set(card.get("interests") or [])
                skill_domains = {taxonomy.skill_domain(skill) for skill in (card.get("skills") or [])}
                if domain not in interests and domain not in skill_domains:
                    continue
        if active_reels and (card.get("reels_count") or 0) == 0:
            continue
        if verified and viewer_is_seeker:
            if account.role == "job_provider" and not card.get("is_verified"):
                continue
            if account.role == "job_seeker" and (card.get("verified_certificates_count") or 0) == 0:
                continue
        if needle:
            haystack = " ".join(
                [
                    card["name"],
                    card.get("headline") or "",
                    card.get("bio") or "",
                    card.get("company_name") or "",
                    card.get("industry") or "",
                    card.get("location") or "",
                    card.get("college") or "",
                    card.get("degree") or "",
                    " ".join(card.get("skills") or []),
                    " ".join(card.get("interests") or []),
                    "job provider company recruiter" if account.role == "job_provider" else "job seeker candidate student",
                ]
            ).lower()
            if needle not in haystack:
                continue
        profiles.append(card)
    profiles.sort(
        key=lambda row: (
            -int(row.get("followers_count") or 0),
            0 if row["role"] == "job_provider" else 1,
            row["name"].lower(),
        )
    )
    profiles = profiles[:60]

    # --- Seeker applications: search your own applications by role, company, status ---
    applications: list[dict] = []
    if viewer_is_seeker:
        rows = list(
            db.scalars(
                select(Application)
                .where(Application.seeker_id == current_user.id)
                .order_by(Application.updated_at.desc(), Application.id.desc())
            ).all()
        )
        for application in rows:
            job = db.get(Job, application.job_id)
            if job is None:
                continue
            if domain and job.domain_tag != domain:
                continue
            if needle:
                provider = db.get(ProviderProfile, job.provider_id)
                haystack = " ".join(
                    [
                        job.title,
                        job.domain_tag,
                        job.location,
                        provider.company_name if provider else "",
                        application.status,
                        "application applied role job",
                    ]
                ).lower()
                if needle not in haystack:
                    continue
            applications.append(application_out(db, application))

    return {
        "jobs": job_rows,
        "companies": companies,
        "candidates": candidates,
        "profiles": profiles,
        "applications": applications,
        "candidate_privacy": "Seeker profiles are visible to all signed-in users as public cards. Contact details and resumes stay private.",
        "filters": {
            "q": q,
            "domain": domain,
            "high_match": high_match,
            "verified": verified,
            "active_reels": active_reels,
            "high_match_applies_to": "jobs_for_seekers" if viewer_is_seeker else "not_applicable_for_providers",
        },
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
