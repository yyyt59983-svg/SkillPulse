"""JSON serializers shared by routers so the frontend gets one consistent shape."""

from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import (
    AnalysisHistory,
    Application,
    Certification,
    Conversation,
    Follow,
    Job,
    Message,
    ProfileRating,
    ProviderProfile,
    Reel,
    ReelInteraction,
    RejectionLog,
    SeekerProfile,
    ShowcaseVideo,
    User,
    UserInterest,
)
from .services import taxonomy
from .services.matcher import compute_match, seeker_interests, seeker_skill_strength_summary
from .services.parser import resume_snippet

STATUS_LABELS = {
    "quick_applied": "Quick Applied",
    "shortlisted": "Shortlisted",
    "interview": "Interview",
    "offer": "Offer",
    "rejected": "Rejected",
}
CERT_STATUS_LABELS = {
    "self_declared": "Self-Declared",
    "pending_review": "Pending Review",
    "verified": "Verified",
}


def iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def provider_summary(db: Session, provider_id: int | None) -> dict | None:
    if provider_id is None:
        return None
    user = db.get(User, provider_id)
    profile = db.get(ProviderProfile, provider_id)
    if not user or not profile:
        return None
    return {
        "id": user.id,
        "name": user.name,
        "company_name": profile.company_name,
        "industry": profile.industry,
        "website_url": profile.website_url,
        "company_size": profile.company_size,
        "location": profile.location,
        "is_verified": profile.is_verified,
        "verified_at": iso(profile.verified_at),
        "headline": user.headline,
        "bio": user.bio,
        "avatar_url": user.avatar_url,
        "cover_url": user.cover_url,
    }


def certificate_out(cert: Certification) -> dict:
    return {
        "id": cert.id,
        "seeker_id": cert.seeker_id,
        "title": cert.title,
        "issuer": cert.issuer,
        "credential_id": cert.credential_id,
        "verification_hash": cert.verification_hash,
        "verification_url": cert.verification_url,
        "file_url": cert.file_url,
        "file_name": cert.file_name,
        "mapped_skills": taxonomy.normalize_skills(cert.mapped_skills_json),
        "verified_status": cert.verified_status,
        "status_label": CERT_STATUS_LABELS.get(cert.verified_status, cert.verified_status),
        "uploaded_at": iso(cert.uploaded_at),
        "verified_at": iso(cert.verified_at),
        "verify_endpoint": f"/api/verify/{cert.verification_hash}",
    }


def showcase_out(row: ShowcaseVideo) -> dict:
    return {
        "id": row.id,
        "seeker_id": row.seeker_id,
        "title": row.title,
        "video_url": row.video_url,
        "skill_tags": row.skill_tags_json or [],
        "status": row.status,
        "notes": row.notes,
        "created_at": iso(row.created_at),
    }


def rating_summary(db: Session, target_user_id: int, viewer_id: int | None = None) -> dict:
    avg_val, count_val = db.execute(
        select(func.avg(ProfileRating.stars), func.count(ProfileRating.id)).where(
            ProfileRating.target_user_id == target_user_id
        )
    ).one()
    my_rating = None
    if viewer_id is not None and viewer_id != target_user_id:
        my_rating = db.scalar(
            select(ProfileRating.stars).where(
                ProfileRating.rater_id == viewer_id,
                ProfileRating.target_user_id == target_user_id,
            )
        )
    return {
        "rating_avg": round(float(avg_val), 1) if avg_val is not None else 0.0,
        "rating_count": int(count_val or 0),
        "my_rating": int(my_rating) if my_rating is not None else None,
    }


def user_posts_counts(db: Session, user: User) -> dict:
    if user.role == "job_provider":
        reels_count = int(db.scalar(select(func.count(Reel.id)).where(Reel.author_id == user.id)) or 0)
        return {"posts_count": reels_count, "certs_count": 0, "reels_count": reels_count}
    certs_count = int(db.scalar(select(func.count(Certification.id)).where(Certification.seeker_id == user.id)) or 0)
    showcase_count = int(db.scalar(select(func.count(ShowcaseVideo.id)).where(ShowcaseVideo.seeker_id == user.id)) or 0)
    return {
        "posts_count": certs_count + showcase_count,
        "certs_count": certs_count,
        "reels_count": showcase_count,
    }


def user_out(db: Session, user: User) -> dict:
    interests = seeker_interests(db, user.id)
    counts = user_posts_counts(db, user)
    ratings = rating_summary(db, user.id, None)
    f_counts = follow_counts(db, user.id, None)
    data = {
        "id": user.id,
        "role": user.role,
        "name": user.name,
        "email": user.email,
        "phone": user.phone,
        "avatar_url": user.avatar_url,
        "cover_url": user.cover_url,
        "totp_enabled": bool(user.totp_enabled),
        "headline": user.headline,
        "bio": user.bio,
        "interests": interests,
        "posts_count": counts["posts_count"],
        "certs_count": counts["certs_count"],
        "reels_count": counts["reels_count"],
        "rating_avg": ratings["rating_avg"],
        "rating_count": ratings["rating_count"],
        "followers_count": f_counts["followers_count"],
        "following_count": f_counts["following_count"],
        "pending_follow_requests_count": f_counts["pending_requests_count"],
        "created_at": iso(user.created_at),
        "seeker_profile": None,
        "provider_profile": None,
    }
    if user.role == "job_seeker":
        profile = db.get(SeekerProfile, user.id)
        if profile:
            certs = list(
                db.scalars(
                    select(Certification)
                    .where(Certification.seeker_id == user.id)
                    .order_by(Certification.uploaded_at.desc())
                ).all()
            )
            skills = set(taxonomy.normalize_skills(profile.skills_json or []))
            skills |= set(taxonomy.extract_skills(profile.resume_text or ""))
            for cert in certs:
                skills |= set(taxonomy.normalize_skills(cert.mapped_skills_json or []))
                skills |= set(taxonomy.extract_skills(f"{cert.title} {cert.file_name}"))
            data["seeker_profile"] = {
                "college": profile.college,
                "degree": profile.degree,
                "grad_year": profile.grad_year,
                "resume_url": profile.resume_url,
                "resume_file_name": profile.resume_url.rsplit("/", 1)[-1] if profile.resume_url else "",
                "resume_text_preview": resume_snippet(profile.resume_text or "", 320),
                "portfolio_url": profile.portfolio_url,
                "github_url": profile.github_url,
                "skills": sorted(skills),
                "claimed_skills": taxonomy.normalize_skills(profile.skills_json or []),
                "profile_vector_dims": len(profile.profile_vector or []),
                "certificates": [certificate_out(cert) for cert in certs],
                "showcase": [
                    showcase_out(row)
                    for row in db.scalars(
                        select(ShowcaseVideo)
                        .where(ShowcaseVideo.seeker_id == user.id)
                        .order_by(ShowcaseVideo.created_at.desc())
                    ).all()
                ],
                "skill_ai_summary": seeker_skill_strength_summary(db, user),
            }
    else:
        profile = db.get(ProviderProfile, user.id)
        if profile:
            open_roles = db.scalar(
                select(func.count(Job.id)).where(Job.provider_id == user.id, Job.is_active.is_(True))
            ) or 0
            data["provider_profile"] = {
                "company_name": profile.company_name,
                "industry": profile.industry,
                "website_url": profile.website_url,
                "company_size": profile.company_size,
                "location": profile.location,
                "is_verified": profile.is_verified,
                "verified_at": iso(profile.verified_at),
                "open_roles": open_roles,
            }
    return data


def job_out(db: Session, job: Job, seeker_user: User | None = None) -> dict:
    provider = provider_summary(db, job.provider_id)
    applicants_count = db.scalar(select(func.count(Application.id)).where(Application.job_id == job.id)) or 0
    reels_count = db.scalar(select(func.count(Reel.id)).where(Reel.linked_job_id == job.id)) or 0
    data = {
        "id": job.id,
        "provider_id": job.provider_id,
        "title": job.title,
        "description": job.description,
        "domain_tag": job.domain_tag,
        "required_skills": taxonomy.normalize_skills(job.required_skills_json or []),
        "preferred_skills": taxonomy.normalize_skills(job.preferred_skills_json or []),
        "experience_level": job.experience_level,
        "location": job.location,
        "employment_type": job.employment_type,
        "is_active": job.is_active,
        "created_at": iso(job.created_at),
        "company": provider,
        "applicants_count": applicants_count,
        "reels_count": reels_count,
        "match_score": None,
        "match_breakdown": None,
    }
    if seeker_user is not None:
        breakdown = compute_match(db, seeker_user, job, include_roadmap=False)
        data["match_score"] = breakdown["total"]
        data["match_breakdown"] = breakdown
    return data


def reel_out(db: Session, reel: Reel, current_user: User) -> dict:
    author = db.get(User, reel.author_id)
    provider = db.get(ProviderProfile, reel.author_id) if author and author.role == "job_provider" else None
    linked_job = db.get(Job, reel.linked_job_id) if reel.linked_job_id else None

    interaction_rows = list(
        db.scalars(
            select(ReelInteraction)
            .where(ReelInteraction.user_id == current_user.id, ReelInteraction.reel_id == reel.id)
            .order_by(ReelInteraction.id.asc())
        ).all()
    )
    liked = any(row.liked for row in interaction_rows)
    saved = any(row.saved_interest for row in interaction_rows)
    comments = []
    for row in interaction_rows:
        if row.comment_text:
            commenter = db.get(User, row.user_id)
            comments.append(
                {
                    "id": row.id,
                    "text": row.comment_text,
                    "author_name": commenter.name if commenter else "SkillPulse member",
                    "created_at": iso(row.created_at),
                }
            )
    comments_count = db.scalar(
        select(func.count(ReelInteraction.id)).where(
            ReelInteraction.reel_id == reel.id, ReelInteraction.comment_text.is_not(None)
        )
    ) or 0

    linked_job_data = None
    if linked_job:
        linked_job_data = {
            "id": linked_job.id,
            "title": linked_job.title,
            "domain_tag": linked_job.domain_tag,
            "location": linked_job.location,
            "employment_type": linked_job.employment_type,
            "experience_level": linked_job.experience_level,
            "required_skills": taxonomy.normalize_skills(linked_job.required_skills_json or []),
            "preferred_skills": taxonomy.normalize_skills(linked_job.preferred_skills_json or []),
            "is_active": linked_job.is_active,
        }

    match = None
    application = None
    if current_user.role == "job_seeker":
        if linked_job:
            breakdown = compute_match(db, current_user, linked_job, include_roadmap=False)
            match = {"score": breakdown["total"], "breakdown": breakdown}
            application = db.scalars(
                select(Application).where(
                    Application.job_id == linked_job.id, Application.seeker_id == current_user.id
                )
            ).first()
        elif author:
            # Non-job reels can still show viewer semantic proximity when linked_job_id is absent.
            pass

    author_counts = user_posts_counts(db, author) if author else {"posts_count": 0, "certs_count": 0, "reels_count": 0}
    author_ratings = rating_summary(db, reel.author_id, current_user.id)
    return {
        "id": reel.id,
        "author_id": reel.author_id,
        "author": {
            "id": author.id if author else reel.author_id,
            "name": author.name if author else "SkillPulse creator",
            "headline": author.headline if author else "",
            "role": author.role if author else reel.role_type,
            "avatar_url": author.avatar_url if author else "",
            "posts_count": author_counts["posts_count"],
            "rating_avg": author_ratings["rating_avg"],
            "rating_count": author_ratings["rating_count"],
        },
        "company": provider_summary(db, reel.author_id) if provider else None,
        "is_verified_recruiter": bool(provider and provider.is_verified),
        "role_type": reel.role_type,
        "linked_job_id": reel.linked_job_id,
        "linked_job": linked_job_data,
        "video_url": reel.video_url,
        "caption": reel.caption,
        "domain_tag": reel.domain_tag,
        "likes_count": reel.likes_count,
        "views_count": reel.views_count,
        "shares_count": reel.shares_count,
        "comments_count": comments_count,
        "comments": comments,
        "created_at": iso(reel.created_at),
        "liked": liked,
        "saved_interest": saved,
        "match_score": match["score"] if match else None,
        "match_breakdown": match["breakdown"] if match else None,
        "application": application_out(db, application, include_job=False) if application else None,
        "is_owner": reel.author_id == current_user.id,
    }


def application_out(db: Session, application: Application, include_job: bool = True) -> dict:
    data = {
        "id": application.id,
        "job_id": application.job_id,
        "seeker_id": application.seeker_id,
        "source_reel_id": application.source_reel_id,
        "match_score": application.match_score,
        "score_breakdown": application.score_breakdown_json or {},
        "status": application.status,
        "status_label": STATUS_LABELS.get(application.status, application.status),
        "applied_at": iso(application.applied_at),
        "updated_at": iso(application.updated_at),
    }
    if include_job:
        job = db.get(Job, application.job_id)
        data["job"] = job_out(db, job) if job else None
    return data


def analysis_out(row: AnalysisHistory, job: Job | None = None, company: dict | None = None) -> dict:
    return {
        "id": row.id,
        "seeker_id": row.seeker_id,
        "job_id": row.job_id,
        "job_title": job.title if job else "",
        "domain_tag": job.domain_tag if job else "",
        "company_name": company.get("company_name", "") if company else "",
        "company_verified": bool(company.get("is_verified")) if company else False,
        "trigger": row.trigger,
        "match_score": row.match_score,
        "hard_skill_score": row.hard_skill_score,
        "semantic_score": row.semantic_score,
        "cert_score": row.cert_score,
        "rejection_adjustment_score": row.rejection_adjustment_score,
        "matched_skills": row.matched_skills_json or [],
        "missing_skills": row.missing_skills_json or [],
        "score_breakdown": row.score_breakdown_json or {},
        "ai_recommendations": row.ai_recommendations or [],
        "formula_snapshot": row.formula_snapshot_json or {},
        "created_at": iso(row.created_at),
    }


def rejection_out(row: RejectionLog, job: Job | None = None) -> dict:
    return {
        "id": row.id,
        "analysis_id": row.analysis_id,
        "seeker_id": row.seeker_id,
        "application_id": row.application_id,
        "job_id": row.job_id,
        "job_title": job.title if job else "",
        "company_name": row.company_name,
        "rejection_tags": row.rejection_tags_json or [],
        "notes": row.notes,
        "weight_adjustments": row.weight_adjustments_json or {},
        "updated_roadmap": row.updated_roadmap_json or [],
        "created_at": iso(row.created_at),
    }


def seeker_candidate_out(db: Session, user: User, match_for_job: Job | None = None) -> dict:
    profile = db.get(SeekerProfile, user.id)
    if not profile:
        return {"id": user.id, "name": user.name}
    certs = list(
        db.scalars(
            select(Certification)
            .where(Certification.seeker_id == user.id)
            .order_by(Certification.uploaded_at.desc())
        ).all()
    )
    skills = set(taxonomy.normalize_skills(profile.skills_json or []))
    skills |= set(taxonomy.extract_skills(profile.resume_text or ""))
    for cert in certs:
        skills |= set(taxonomy.normalize_skills(cert.mapped_skills_json or []))
    data = {
        "id": user.id,
        "name": user.name,
        "headline": user.headline,
        "bio": user.bio,
        "avatar_url": user.avatar_url,
        "cover_url": user.cover_url,
        "college": profile.college,
        "degree": profile.degree,
        "grad_year": profile.grad_year,
        "portfolio_url": profile.portfolio_url,
        "github_url": profile.github_url,
        "interests": seeker_interests(db, user.id),
        "skills": sorted(skills),
        "verified_skills": sorted(
            {
                skill
                for cert in certs
                if cert.verified_status == "verified"
                for skill in taxonomy.normalize_skills(cert.mapped_skills_json or [])
            }
        ),
        "certificates": [certificate_out(cert) for cert in certs],
        "verified_certificates_count": sum(1 for cert in certs if cert.verified_status == "verified"),
        "showcase_count": db.scalar(select(func.count(ShowcaseVideo.id)).where(ShowcaseVideo.seeker_id == user.id)) or 0,
        "match_score": None,
    }
    return data


def follow_counts(db: Session, user_id: int, viewer_id: int | None = None) -> dict:
    followers = (
        db.scalar(select(func.count(Follow.id)).where(Follow.following_id == user_id, Follow.status == "accepted")) or 0
    )
    following = (
        db.scalar(select(func.count(Follow.id)).where(Follow.follower_id == user_id, Follow.status == "accepted")) or 0
    )
    pending_requests = (
        db.scalar(select(func.count(Follow.id)).where(Follow.following_id == user_id, Follow.status == "pending")) or 0
    )
    viewer_row = None
    target_row = None
    if viewer_id is not None and viewer_id != user_id:
        viewer_row = db.scalars(
            select(Follow).where(Follow.follower_id == viewer_id, Follow.following_id == user_id)
        ).first()
        target_row = db.scalars(
            select(Follow).where(Follow.follower_id == user_id, Follow.following_id == viewer_id)
        ).first()
    follow_status = viewer_row.status if viewer_row is not None else "none"
    is_following = follow_status == "accepted"
    follows_you = target_row is not None and target_row.status == "accepted"
    incoming_request_id = target_row.id if (target_row is not None and target_row.status == "pending") else None
    is_mutual = is_following and follows_you
    return {
        "followers_count": int(followers),
        "following_count": int(following),
        "pending_requests_count": int(pending_requests),
        "is_following": is_following,
        "follow_status": follow_status,
        "follows_you": follows_you,
        "incoming_request_id": incoming_request_id,
        "is_mutual": is_mutual,
    }


def _public_seeker_strength(
    user: User,
    profile: SeekerProfile,
    skills_count: int,
    verified_certs: int,
    showcase_count: int,
    apps_count: int,
) -> dict:
    checklist = [
        {"label": "Headline added", "done": bool((user.headline or "").strip())},
        {"label": "About section written", "done": bool((user.bio or "").strip())},
        {"label": "Education added", "done": bool((profile.college or "").strip() and (profile.degree or "").strip())},
        {"label": "Resume uploaded", "done": bool((profile.resume_url or "").strip())},
        {"label": "Three or more skills", "done": skills_count >= 3},
        {"label": "Portfolio or GitHub link", "done": bool((profile.portfolio_url or "").strip() or (profile.github_url or "").strip())},
        {"label": "Verified certificate", "done": verified_certs > 0},
        {"label": "Showcase video added", "done": showcase_count > 0},
        {"label": "First application sent", "done": apps_count > 0},
    ]
    done = sum(1 for item in checklist if item["done"])
    score = round((done / len(checklist)) * 100) if checklist else 0
    return {"score": score, "checklist": checklist}


def public_profile_out(db: Session, user: User, viewer_id: int | None = None) -> dict:
    """Public profile card including strength/performance stats. Never leaks email, phone, or resume files."""
    counts = user_posts_counts(db, user)
    ratings = rating_summary(db, user.id, viewer_id)
    data: dict = {
        "id": user.id,
        "role": user.role,
        "name": user.name,
        "headline": user.headline,
        "bio": user.bio,
        "avatar_url": user.avatar_url,
        "cover_url": user.cover_url,
        "created_at": iso(user.created_at),
        "is_self": viewer_id == user.id,
        "posts_count": counts["posts_count"],
        "certs_count": counts["certs_count"],
        "reels_count": counts["reels_count"],
        "rating_avg": ratings["rating_avg"],
        "rating_count": ratings["rating_count"],
        "my_rating": ratings["my_rating"],
        **follow_counts(db, user.id, viewer_id),
    }
    if user.role == "job_provider":
        provider = db.get(ProviderProfile, user.id)
        provider_reels = list(
            db.scalars(select(Reel).where(Reel.author_id == user.id).order_by(Reel.created_at.desc())).all()
        )
        provider_jobs = list(
            db.scalars(select(Job).where(Job.provider_id == user.id).order_by(Job.created_at.desc())).all()
        )
        total_views = sum(r.views_count for r in provider_reels)
        total_likes = sum(r.likes_count for r in provider_reels)
        total_shares = sum(r.shares_count for r in provider_reels)
        total_comments = 0
        total_quick_applies = 0
        for r in provider_reels:
            total_comments += int(
                db.scalar(
                    select(func.count(ReelInteraction.id)).where(
                        ReelInteraction.reel_id == r.id, ReelInteraction.comment_text.is_not(None)
                    )
                )
                or 0
            )
            total_quick_applies += int(
                db.scalar(select(func.count(Application.id)).where(Application.source_reel_id == r.id)) or 0
            )
        total_applicants = 0
        funnel = {"quick_applied": 0, "shortlisted": 0, "interview": 0, "offer": 0, "rejected": 0}
        for job in provider_jobs:
            apps = list(db.scalars(select(Application).where(Application.job_id == job.id)).all())
            total_applicants += len(apps)
            for app in apps:
                funnel[app.status] = funnel.get(app.status, 0) + 1
        conversion_pct = round((total_quick_applies / total_views) * 100.0, 2) if total_views else 0.0
        engagement_pct = round(((total_likes + total_comments + total_shares) / total_views) * 100.0, 2) if total_views else 0.0
        open_jobs_list = [j for j in provider_jobs if j.is_active]
        if provider is not None:
            data.update(
                {
                    "company_name": provider.company_name,
                    "industry": provider.industry,
                    "website_url": provider.website_url,
                    "company_size": provider.company_size,
                    "location": provider.location,
                    "is_verified": provider.is_verified,
                    "interests": seeker_interests(db, user.id),
                    "open_roles": len(open_jobs_list),
                    "reels_count": len(provider_reels),
                    "performance": {
                        "reels_count": len(provider_reels),
                        "jobs_count": len(provider_jobs),
                        "open_roles": len(open_jobs_list),
                        "views": total_views,
                        "likes": total_likes,
                        "comments": total_comments,
                        "shares": total_shares,
                        "quick_applies": total_quick_applies,
                        "applicants": total_applicants,
                        "conversion_pct": conversion_pct,
                        "avg_engagement_pct": engagement_pct,
                        "funnel": funnel,
                    },
                    "open_jobs": [
                        {
                            "id": j.id,
                            "title": j.title,
                            "domain_tag": j.domain_tag,
                            "location": j.location,
                            "employment_type": j.employment_type,
                            "experience_level": j.experience_level,
                            "required_skills": taxonomy.normalize_skills(j.required_skills_json or []),
                        }
                        for j in open_jobs_list[:8]
                    ],
                    "reels": [
                        {
                            "id": r.id,
                            "caption": r.caption,
                            "video_url": r.video_url,
                            "domain_tag": r.domain_tag,
                            "views_count": r.views_count,
                            "likes_count": r.likes_count,
                            "created_at": iso(r.created_at),
                        }
                        for r in provider_reels
                    ],
                }
            )
    else:
        profile = db.get(SeekerProfile, user.id)
        if profile is not None:
            certs = list(
                db.scalars(
                    select(Certification)
                    .where(Certification.seeker_id == user.id)
                    .order_by(Certification.uploaded_at.desc())
                ).all()
            )
            showcases = list(
                db.scalars(
                    select(ShowcaseVideo)
                    .where(ShowcaseVideo.seeker_id == user.id)
                    .order_by(ShowcaseVideo.created_at.desc())
                ).all()
            )
            skills = set(taxonomy.normalize_skills(profile.skills_json or []))
            skills |= set(taxonomy.extract_skills(profile.resume_text or ""))
            for cert in certs:
                skills |= set(taxonomy.normalize_skills(cert.mapped_skills_json or []))
                skills |= set(taxonomy.extract_skills(f"{cert.title} {cert.file_name}"))
            verified_skills = sorted(
                {
                    skill
                    for cert in certs
                    if cert.verified_status == "verified"
                    for skill in taxonomy.normalize_skills(cert.mapped_skills_json or [])
                }
            )
            verified_certs_count = sum(1 for cert in certs if cert.verified_status == "verified")
            apps_all = list(db.scalars(select(Application).where(Application.seeker_id == user.id)).all())
            active_apps = sum(1 for app in apps_all if app.status not in ("rejected", "offer"))
            interviews_count = sum(1 for app in apps_all if app.status in ("interview", "offer"))
            data.update(
                {
                    "college": profile.college,
                    "degree": profile.degree,
                    "grad_year": profile.grad_year,
                    "portfolio_url": profile.portfolio_url,
                    "github_url": profile.github_url,
                    "skills": sorted(skills),
                    "verified_skills": verified_skills,
                    "interests": seeker_interests(db, user.id),
                    "verified_certificates_count": verified_certs_count,
                    "total_certificates_count": len(certs),
                    "active_applications_count": active_apps,
                    "interviews_count": interviews_count,
                    "profile_strength": _public_seeker_strength(
                        user,
                        profile,
                        len(skills),
                        verified_certs_count,
                        len(showcases),
                        len(apps_all),
                    ),
                    "showcase_count": len(showcases),
                    "showcase": [showcase_out(row) for row in showcases],
                    "skill_ai_summary": seeker_skill_strength_summary(db, user),
                    "certificates": [
                        {
                            "id": cert.id,
                            "title": cert.title,
                            "issuer": cert.issuer,
                            "file_url": cert.file_url,
                            "file_name": cert.file_name,
                            "mapped_skills": taxonomy.normalize_skills(cert.mapped_skills_json or []),
                            "verified_status": cert.verified_status,
                            "status_label": CERT_STATUS_LABELS.get(cert.verified_status, cert.verified_status),
                            "uploaded_at": iso(cert.uploaded_at),
                        }
                        for cert in certs
                    ],
                }
            )
    return data


def _author_card(db: Session, author: User, viewer_id: int) -> dict:
    provider = db.get(ProviderProfile, author.id) if author.role == "job_provider" else None
    counts = user_posts_counts(db, author)
    ratings = rating_summary(db, author.id, viewer_id)
    return {
        "id": author.id,
        "name": provider.company_name if provider else author.name,
        "person_name": author.name,
        "headline": author.headline or (provider.industry if provider else ""),
        "role": author.role,
        "avatar_url": author.avatar_url,
        "is_verified": bool(provider and provider.is_verified),
        "posts_count": counts["posts_count"],
        "rating_avg": ratings["rating_avg"],
        "rating_count": ratings["rating_count"],
        "my_rating": ratings["my_rating"],
    }


def community_posts_feed(db: Session, current_user: User, domain: str = "", limit: int = 60) -> list[dict]:
    """Unified feed combining all active users' certificates, showcase video reels, and provider reels."""
    items: list[dict] = []
    domain_clean = domain.strip()

    certs = list(db.scalars(select(Certification).order_by(Certification.uploaded_at.desc()).limit(limit)).all())
    for cert in certs:
        author = db.get(User, cert.seeker_id)
        if author is None or author.scheduled_delete_at is not None:
            continue
        skills = taxonomy.normalize_skills(cert.mapped_skills_json or [])
        cert_domains = [taxonomy.skill_domain(s) for s in skills if taxonomy.skill_domain(s)]
        if domain_clean and domain_clean not in cert_domains:
            continue
        ext = cert.file_name.rsplit(".", 1)[-1].lower() if "." in cert.file_name else ""
        media_type = "image" if ext in {"png", "jpg", "jpeg", "webp", "gif"} else "pdf" if ext == "pdf" else "none"
        items.append(
            {
                "uid": f"cert-{cert.id}",
                "kind": "certificate",
                "item_id": cert.id,
                "author_id": author.id,
                "author": _author_card(db, author, current_user.id),
                "title": cert.title,
                "issuer": cert.issuer,
                "file_url": cert.file_url,
                "file_name": cert.file_name,
                "media_type": media_type,
                "verified_status": cert.verified_status,
                "status_label": CERT_STATUS_LABELS.get(cert.verified_status, cert.verified_status),
                "skills": skills,
                "domain_tag": cert_domains[0] if cert_domains else "",
                "created_at": iso(cert.uploaded_at) or "",
                "is_owner": author.id == current_user.id,
            }
        )

    showcases = list(db.scalars(select(ShowcaseVideo).order_by(ShowcaseVideo.created_at.desc()).limit(limit)).all())
    for row in showcases:
        author = db.get(User, row.seeker_id)
        if author is None or author.scheduled_delete_at is not None:
            continue
        skills = taxonomy.normalize_skills(row.skill_tags_json or [])
        row_domains = [taxonomy.skill_domain(s) for s in skills if taxonomy.skill_domain(s)]
        if domain_clean and domain_clean not in row_domains:
            continue
        items.append(
            {
                "uid": f"showcase-{row.id}",
                "kind": "showcase",
                "item_id": row.id,
                "author_id": author.id,
                "author": _author_card(db, author, current_user.id),
                "title": row.title,
                "notes": row.notes,
                "video_url": row.video_url,
                "status": row.status,
                "skills": skills,
                "domain_tag": row_domains[0] if row_domains else "",
                "created_at": iso(row.created_at) or "",
                "is_owner": author.id == current_user.id,
            }
        )

    reels_q = select(Reel).order_by(Reel.created_at.desc()).limit(limit)
    if domain_clean:
        reels_q = select(Reel).where(Reel.domain_tag == domain_clean).order_by(Reel.created_at.desc()).limit(limit)
    for reel in db.scalars(reels_q).all():
        author = db.get(User, reel.author_id)
        if author is None or author.scheduled_delete_at is not None:
            continue
        items.append(
            {
                "uid": f"reel-{reel.id}",
                "kind": "reel",
                "item_id": reel.id,
                "author_id": author.id,
                "author": _author_card(db, author, current_user.id),
                "reel": reel_out(db, reel, current_user),
                "created_at": iso(reel.created_at) or "",
                "is_owner": author.id == current_user.id,
            }
        )

    items.sort(key=lambda row: row["created_at"], reverse=True)
    return items[:limit]


def peer_summary(db: Session, user: User) -> dict:
    provider = db.get(ProviderProfile, user.id) if user.role == "job_provider" else None
    return {
        "id": user.id,
        "name": user.name,
        "role": user.role,
        "headline": user.headline,
        "avatar_url": user.avatar_url,
        "company_name": provider.company_name if provider else "",
        "is_verified": bool(provider and provider.is_verified),
    }


def message_out(message: Message) -> dict:
    return {
        "id": message.id,
        "conversation_id": message.conversation_id,
        "sender_id": message.sender_id,
        "body": message.body,
        "attachment_url": message.attachment_url,
        "attachment_name": message.attachment_name,
        "attachment_type": message.attachment_type,
        "attachment_size": message.attachment_size,
        "created_at": iso(message.created_at),
        "read_at": iso(message.read_at),
    }


def conversation_peer_id(conversation: Conversation, viewer_id: int) -> int:
    return conversation.user_b_id if conversation.user_a_id == viewer_id else conversation.user_a_id


def conversation_out(db: Session, conversation: Conversation, viewer_id: int) -> dict:
    peer_id = conversation_peer_id(conversation, viewer_id)
    peer = db.get(User, peer_id)
    last = db.scalars(
        select(Message).where(Message.conversation_id == conversation.id).order_by(Message.id.desc()).limit(1)
    ).first()
    unread = db.scalar(
        select(func.count(Message.id)).where(
            Message.conversation_id == conversation.id,
            Message.sender_id != viewer_id,
            Message.read_at.is_(None),
        )
    ) or 0
    return {
        "id": conversation.id,
        "peer": peer_summary(db, peer) if peer else None,
        "last_message": message_out(last) if last else None,
        "unread_count": int(unread),
        "created_at": iso(conversation.created_at),
        "updated_at": iso(conversation.updated_at),
    }
