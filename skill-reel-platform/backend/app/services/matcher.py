"""Explainable hybrid matcher: 50% skills, 25% vector, 15% credentials, 10% feedback."""

import math

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import (
    Certification,
    Job,
    ProviderProfile,
    RejectionLog,
    SeekerProfile,
    User,
    UserInterest,
)
from . import taxonomy
from .embeddings import cosine_similarity, embed_with_source

WEIGHTS = {
    "hard_skills": 0.50,
    "semantic": 0.25,
    "verified_credentials": 0.15,
    "rejection_loop": 0.10,
}
WEIGHT_POINTS = {
    "hard_skills": 50.0,
    "semantic": 25.0,
    "verified_credentials": 15.0,
    "rejection_loop": 10.0,
}
CERT_STATUS_FACTOR = {"self_declared": 0.25, "pending_review": 0.50, "verified": 1.0}
FEEDBACK_BASELINE = 0.5
FEEDBACK_PENALTY = 0.18
FEEDBACK_RECOVERY = 0.25
REQUIRED_WEIGHT = 1.0
PREFERRED_WEIGHT = 0.5
RECENT_REJECTION_LIMIT = 10


def _round(value: float, digits: int = 4) -> float:
    return round(float(value), digits)


def _clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def seeker_certs(db: Session, seeker_id: int) -> list[Certification]:
    return list(
        db.scalars(
            select(Certification).where(Certification.seeker_id == seeker_id).order_by(Certification.uploaded_at.desc())
        ).all()
    )


def seeker_interests(db: Session, seeker_id: int) -> list[str]:
    return list(
        db.scalars(
            select(UserInterest.domain_tag).where(UserInterest.user_id == seeker_id).order_by(UserInterest.id.asc())
        ).all()
    )


def base_skills(seeker: SeekerProfile, user: User) -> list[str]:
    claimed = normalize_or_empty(seeker.skills_json)
    extracted = taxonomy.extract_skills(
        "\n".join([seeker.resume_text or "", user.headline or "", user.bio or ""])
    )
    return taxonomy.normalize_skills(claimed + extracted)


def normalize_or_empty(values: list | None) -> list[str]:
    return [str(value) for value in (values or []) if str(value).strip()]


def cert_factor_map(certs: list[Certification]) -> dict[str, float]:
    factors: dict[str, float] = {}
    for cert in certs:
        factor = CERT_STATUS_FACTOR.get(cert.verified_status, 0.25)
        for skill in taxonomy.normalize_skills(cert.mapped_skills_json):
            factors[skill] = max(factors.get(skill, 0.0), factor)
    return factors


def build_profile_corpus(
    user: User,
    seeker: SeekerProfile,
    interests: list[str],
    certs: list[Certification],
    skills: list[str],
) -> str:
    parts = [
        f"Headline: {user.headline}",
        f"Bio: {user.bio}",
        f"Education: {seeker.degree} {seeker.college}",
        "Skills:\n" + "\n".join(f"Skills: {', '.join(skills)}" for _ in range(4)),
        "Career interests:\n" + "\n".join(f"Career interests: {', '.join(interests)}" for _ in range(5)),
        f"Resume: {(seeker.resume_text or '')[:2600]}",
    ]
    if certs:
        cert_text = "; ".join(
            f"{cert.title} from {cert.issuer} covering {', '.join(taxonomy.normalize_skills(cert.mapped_skills_json))}"
            for cert in certs
        )
        parts.append(f"Certifications: {cert_text}\nCertifications: {cert_text}")
    return "\n".join(parts)


def build_job_corpus(job: Job, company_name: str = "") -> str:
    required = taxonomy.normalize_skills(job.required_skills_json)
    preferred = taxonomy.normalize_skills(job.preferred_skills_json)
    return "\n".join(
        [
            f"Role: {job.title}\nRole: {job.title}",
            f"Company: {company_name}",
            "Domain:\n" + "\n".join(f"Domain: {job.domain_tag}" for _ in range(5)),
            f"Description: {job.description[:1200]}",
            "Required:\n" + "\n".join(f"Required skills: {', '.join(required)}" for _ in range(4)),
            f"Preferred skills: {', '.join(preferred)}",
            f"Experience: {job.experience_level}",
            f"Employment: {job.employment_type}",
            f"Location: {job.location}",
        ]
    )


def profile_vector(
    db: Session,
    user: User,
    seeker: SeekerProfile,
    acquired_skills: list[str] | None = None,
) -> tuple[list[float], str, list[str], list[Certification], list[str]]:
    certs = seeker_certs(db, user.id)
    interests = seeker_interests(db, user.id)
    skills = acquired_skills if acquired_skills is not None else base_skills(seeker, user)
    corpus = build_profile_corpus(user, seeker, interests, certs, skills)
    vector, source = embed_with_source(corpus)
    seeker.profile_vector = vector
    return vector, source, skills, certs, interests


def _tag_impacts(
    logs: list[RejectionLog],
    job_skills: set[str],
    factors: dict[str, float],
) -> tuple[list[dict], list[dict]]:
    penalties: list[dict] = []
    recoveries: list[dict] = []
    for log in logs[:RECENT_REJECTION_LIMIT]:
        for tag in log.rejection_tags_json or []:
            mapped = taxonomy.skills_for_rejection_tag(str(tag))
            relevant = [skill for skill in mapped if skill in job_skills]
            if not relevant:
                continue
            best_factor = max((factors.get(skill, 0.0) for skill in mapped), default=0.0)
            chosen_skill = next((skill for skill in relevant if factors.get(skill, 0.0) == best_factor), relevant[0])
            if best_factor > 0:
                recoveries.append(
                    {
                        "tag": tag,
                        "skill": chosen_skill,
                        "log_id": log.id,
                        "company_name": log.company_name,
                        "factor": _round(best_factor, 2),
                        "delta": _round(FEEDBACK_RECOVERY * best_factor, 3),
                    }
                )
            else:
                penalties.append(
                    {
                        "tag": tag,
                        "skill": chosen_skill,
                        "log_id": log.id,
                        "company_name": log.company_name,
                        "delta": -FEEDBACK_PENALTY,
                    }
                )
    return penalties, recoveries


def _feedback_component(
    logs: list[RejectionLog],
    job_skills: set[str],
    factors: dict[str, float],
) -> dict:
    penalties, recoveries = _tag_impacts(logs, job_skills, factors)
    gain = sum(item["delta"] for item in recoveries)
    loss = sum(item["delta"] for item in penalties)
    raw_delta = gain + loss
    adjusted = _clamp(FEEDBACK_BASELINE + raw_delta)
    return {
        "score": _round(adjusted, 4),
        "weighted": _round(adjusted * WEIGHT_POINTS["rejection_loop"], 2),
        "baseline": FEEDBACK_BASELINE,
        "raw_delta": _round(raw_delta, 3),
        "log_count": len(logs[:RECENT_REJECTION_LIMIT]),
        "penalty_per_unresolved_tag": FEEDBACK_PENALTY,
        "recovery_per_verified_tag": FEEDBACK_RECOVERY,
        "penalties": penalties,
        "recoveries": recoveries,
    }


def _roadmap_from_breakdown(job: Job, breakdown: dict) -> list[dict]:
    steps: dict[str, dict] = {}

    def add_step(skill: str, reason: str, priority: str, status: str, source: str, evidence: str = "") -> None:
        hours = 18 + (sum(ord(ch) for ch in skill) % 3) * 6
        step = steps.get(skill)
        if step is None:
            steps[skill] = {
                "skill": skill,
                "priority": priority,
                "status": status,
                "why": reason,
                "source": source,
                "evidence": evidence,
                "estimated_hours": hours,
                "actions": [
                    f"Complete one guided module or project that applies {skill}.",
                    f"Publish a small proof of work for {skill} on your profile.",
                    f"Upload a certificate mapped to {skill} in Cert Hub+ and verify it.",
                ],
            }
            return
        step["evidence"] = "; ".join(filter(None, [step.get("evidence", ""), evidence]))
        if priority == "critical":
            step["priority"] = "critical"
            step["why"] = reason
        if status == "recovered":
            step["status"] = "recovered"
        elif status == "recovering" and step["status"] != "recovered":
            step["status"] = "recovering"
            step["why"] = reason

    hard = breakdown["components"]["hard_skills"]
    for skill in hard["required_missing"]:
        add_step(skill, f"Required for {job.title}.", "high", "pending", "skill_gap")
    for skill in hard["preferred_missing"]:
        add_step(skill, f"Preferred for {job.title}; adds a bonus to hard-skill coverage.", "medium", "pending", "skill_gap")

    feedback = breakdown["components"]["rejection_loop"]
    for item in feedback["penalties"]:
        add_step(
            item["skill"],
            f"Recent rejection feedback ({item['company_name'] or 'interview'}) flagged {item['tag']}.",
            "critical",
            "pending",
            "rejection_feedback",
            f"{item['tag']} at {item['company_name'] or 'interview'}",
        )
    for item in feedback["recoveries"]:
        status = "recovered" if item["factor"] >= 1.0 else "recovering"
        add_step(
            item["skill"],
            f"Certificate addresses the {item['tag']} rejection signal. "
            + ("Credential is verified." if status == "recovered" else "Verify the credential to unlock full recovery."),
            "critical",
            status,
            "rejection_recovery",
            f"{item['tag']} at {item['company_name'] or 'interview'}",
        )

    order = {"critical": 0, "high": 1, "medium": 2}
    status_order = {"pending": 0, "recovering": 1, "recovered": 2}
    return sorted(steps.values(), key=lambda s: (status_order[s["status"]], order[s["priority"]], s["skill"]))


def compute_match(
    db: Session,
    seeker_user: User,
    job: Job,
    extra_skills: list[str] | None = None,
    *,
    save_vector: bool = True,
    include_roadmap: bool = True,
) -> dict:
    """Compute the full explainable breakdown for one seeker and one job."""
    seeker = db.get(SeekerProfile, seeker_user.id)
    if seeker is None:
        raise ValueError("Seeker profile is missing for this user.")
    provider = db.get(ProviderProfile, job.provider_id)

    certs = seeker_certs(db, seeker_user.id)
    interests = seeker_interests(db, seeker_user.id)
    logs = list(
        db.scalars(
            select(RejectionLog)
            .where(RejectionLog.seeker_id == seeker_user.id)
            .order_by(RejectionLog.created_at.desc(), RejectionLog.id.desc())
        ).all()
    )

    base = base_skills(seeker, seeker_user)
    factors = cert_factor_map(certs)
    extra = taxonomy.normalize_skills(extra_skills or [])
    acquired = taxonomy.normalize_skills(base + list(factors.keys()) + extra)

    # Profile vector is rebuilt from the current closed-loop state.
    corpus = build_profile_corpus(seeker_user, seeker, interests, certs, acquired)
    prof_vec, prof_source = embed_with_source(corpus)
    if save_vector:
        seeker.profile_vector = prof_vec

    job_corpus = build_job_corpus(job, provider.company_name if provider else "")
    job_vec = job.job_vector
    if not job_vec:
        job_vec, _ = embed_with_source(job_corpus)
        job.job_vector = job_vec

    required = taxonomy.normalize_skills(job.required_skills_json)
    preferred = [skill for skill in taxonomy.normalize_skills(job.preferred_skills_json) if skill not in required]
    required_set, preferred_set, acquired_set = set(required), set(preferred), set(acquired)

    # 1) Hard skills: required has weight 1.0 and preferred has weight 0.5.
    weighted_total = REQUIRED_WEIGHT * len(required) + PREFERRED_WEIGHT * len(preferred)
    covered_weight = 0.0
    required_matched = [s for s in required if s in acquired_set]
    required_missing = [s for s in required if s not in acquired_set]
    preferred_matched = [s for s in preferred if s in acquired_set]
    preferred_missing = [s for s in preferred if s not in acquired_set]
    covered_weight += REQUIRED_WEIGHT * len(required_matched) + PREFERRED_WEIGHT * len(preferred_matched)
    hard_score = covered_weight / weighted_total if weighted_total > 0 else 0.0
    matched_skills = required_matched + preferred_matched
    missing_skills = required_missing + preferred_missing

    # 2) Semantic: cosine similarity between profile_vector and job_vector.
    cosine = cosine_similarity(prof_vec, list(job_vec))
    semantic_score = _clamp(cosine)

    # 3) Verified credentials: weighted coverage of required skills by mapped certs.
    cert_contributors: list[dict] = []
    if required:
        cert_points = 0.0
        for skill in required:
            factor = factors.get(skill, 0.0)
            cert_points += factor
            if factor > 0:
                cert_titles = [
                    cert.title
                    for cert in certs
                    if skill in taxonomy.normalize_skills(cert.mapped_skills_json)
                ]
                cert_contributors.append(
                    {
                        "skill": skill,
                        "factor": factor,
                        "status": next(
                            (
                                cert.verified_status
                                for cert in certs
                                if cert.verified_status == "verified"
                                and skill in taxonomy.normalize_skills(cert.mapped_skills_json)
                            ),
                            next(
                                (
                                    cert.verified_status
                                    for cert in certs
                                    if skill in taxonomy.normalize_skills(cert.mapped_skills_json)
                                ),
                                "self_declared",
                            ),
                        ),
                        "certificates": cert_titles,
                    }
                )
        cert_score = cert_points / len(required)
    else:
        cert_score = 0.0

    # 4) Rejection loop: neutral 0.5, -0.18 per unresolved relevant tag, + recovery per cert.
    job_skill_union = required_set | preferred_set
    feedback = _feedback_component(logs, job_skill_union, factors)

    hard_weighted = hard_score * WEIGHT_POINTS["hard_skills"]
    semantic_weighted = semantic_score * WEIGHT_POINTS["semantic"]
    cert_weighted = cert_score * WEIGHT_POINTS["verified_credentials"]
    total = _clamp((hard_weighted + semantic_weighted + cert_weighted + feedback["weighted"]) / 100.0) * 100.0

    cold_start = not (seeker.resume_text or "").strip() and not normalize_or_empty(seeker.skills_json) and not certs
    if cold_start:
        cold_start_basis = ["Interest Matrix", "Degree and headline"]
    elif not (seeker.resume_text or "").strip():
        cold_start_basis = ["Profile skills", "Interest Matrix", "Certificates"]
    else:
        cold_start_basis = []

    breakdown = {
        "total": _round(total, 1),
        "weights": dict(WEIGHTS),
        "weight_points": dict(WEIGHT_POINTS),
        "formula": "0.50*Hard + 0.25*Semantic + 0.15*Credentials + 0.10*RejectionLoop",
        "components": {
            "hard_skills": {
                "score": _round(hard_score, 4),
                "weighted": _round(hard_weighted, 2),
                "max_points": WEIGHT_POINTS["hard_skills"],
                "required_total": len(required),
                "preferred_total": len(preferred),
                "required": required,
                "preferred": preferred,
                "required_matched": required_matched,
                "required_missing": required_missing,
                "preferred_matched": preferred_matched,
                "preferred_missing": preferred_missing,
                "matched": matched_skills,
                "missing": missing_skills,
                "alias_normalized": True,
            },
            "semantic": {
                "score": _round(semantic_score, 4),
                "weighted": _round(semantic_weighted, 2),
                "max_points": WEIGHT_POINTS["semantic"],
                "cosine": _round(cosine, 4),
                "vector_source": prof_source,
                "vector_dim": settings.embedding_dim,
                "profile_dims": len(prof_vec),
                "job_dims": len(job_vec),
            },
            "verified_credentials": {
                "score": _round(cert_score, 4),
                "weighted": _round(cert_weighted, 2),
                "max_points": WEIGHT_POINTS["verified_credentials"],
                "verified_count": sum(1 for cert in certs if cert.verified_status == "verified"),
                "pending_count": sum(1 for cert in certs if cert.verified_status == "pending_review"),
                "self_declared_count": sum(1 for cert in certs if cert.verified_status == "self_declared"),
                "status_factors": dict(CERT_STATUS_FACTOR),
                "contributors": cert_contributors,
            },
            "rejection_loop": feedback,
        },
        "matched_skills": matched_skills,
        "missing_skills": missing_skills,
        "acquired_skills": acquired,
        "base_skills": base,
        "extra_skills": extra,
        "job_skills": required + preferred,
        "cold_start": cold_start,
        "cold_start_basis": cold_start_basis,
        "interests": interests,
    }

    if include_roadmap:
        breakdown["roadmap"] = _roadmap_from_breakdown(job, breakdown)
        breakdown["recommendations"] = breakdown["roadmap"]
    return breakdown


def domain_ranker(db: Session, seeker_user: User) -> dict:
    """Rank the five career tracks with a softmax over skills, interests and vector fit."""
    seeker = db.get(SeekerProfile, seeker_user.id)
    if seeker is None:
        raise ValueError("Seeker profile is missing for this user.")
    certs = seeker_certs(db, seeker_user.id)
    interests = seeker_interests(db, seeker_user.id)
    base = base_skills(seeker, seeker_user)
    acquired = set(taxonomy.normalize_skills(base + list(cert_factor_map(certs).keys())))
    vector, source, _, _, _ = profile_vector(db, seeker_user, seeker)

    rows: list[dict] = []
    for domain in taxonomy.domains():
        skills = taxonomy.domain_skills(domain)
        domain_set = set(skills)
        overlap = sorted(acquired & domain_set)
        skill_signal = min(1.0, len(overlap) / 3.0)
        interest_signal = 1.0 if domain in interests else 0.0
        domain_vec, _ = embed_with_source(
            f"Career track: {domain}. Skills: {', '.join(skills)}. {domain} projects and jobs."
        )
        semantic_signal = cosine_similarity(vector, domain_vec)
        raw = 0.55 * skill_signal + 0.25 * interest_signal + 0.20 * semantic_signal
        rows.append(
            {
                "domain": domain,
                "raw_score": raw,
                "skill_signal": _round(skill_signal, 3),
                "interest_signal": interest_signal,
                "semantic_signal": _round(semantic_signal, 3),
                "evidence_skills": overlap,
                "domain_skills": skills,
            }
        )

    temperature = 6.0
    peak = max(row["raw_score"] for row in rows)
    exps = [math.exp(temperature * (row["raw_score"] - peak)) for row in rows]
    total = sum(exps) or 1.0
    for row, value in zip(rows, exps):
        row["probability"] = _round(value / total * 100.0, 1)
        row["raw_score"] = _round(row["raw_score"], 3)
    rows.sort(key=lambda row: row["probability"], reverse=True)
    return {
        "source": source,
        "interests": interests,
        "acquired_skills": sorted(acquired),
        "ranking": rows,
        "top_domain": rows[0]["domain"] if rows else None,
        "method": "Softmax over 55% skill overlap, 25% Interest Matrix and 20% vector similarity.",
    }
