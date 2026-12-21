"""Idempotent baseline seed: demo accounts only.

No jobs, reels or company listings are pre-filled. Companies appear in the
directory and reels appear in the feed only after a company account posts one.
The seeded seeker starts with a profile, a PDF resume and two certificates.
"""

import argparse
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from sqlalchemy import func, select

from .config import BACKEND_DIR
from .database import Base, SessionLocal, engine, init_db
from .models import (
    Application,
    Certification,
    Job,
    ProviderProfile,
    Reel,
    SeekerProfile,
    ShowcaseVideo,
    User,
    UserInterest,
)
from .security import hash_password, sha256_hex
from .services import taxonomy
from .services.embeddings import embed
from .services.feedback import snapshot_analysis
from .services.matcher import build_job_corpus
from .services.parser import extract_resume_text
from .services.storage import save_bytes

DEMO_PASSWORD = "demo1234"
GMAIL_DEMO_EMAIL = "riyaverma.demo@gmail.com"
GMAIL_DEMO_PASSWORD = "Demo@2026"
TECHNOVA_AVATAR_URL = "data:image/svg+xml;utf8," + quote(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">'
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
    '<stop offset="0%" stop-color="#0F172A"/><stop offset="100%" stop-color="#2563EB"/>'
    '</linearGradient></defs>'
    '<rect width="120" height="120" rx="28" fill="url(#g)"/>'
    '<text x="60" y="72" text-anchor="middle" font-family="Arial,sans-serif" font-size="44" font-weight="800" fill="#FFFFFF">TN</text>'
    '</svg>'
)


def _add_interests(db, user_id: int, domains: list[str]) -> None:
    for domain in domains:
        db.add(UserInterest(user_id=user_id, domain_tag=domain))


def _add_provider(db, email: str, name: str, company: str, industry: str, website: str, size: str, location: str, verified: bool, headline: str, bio: str, interests: list[str], created_at: datetime, avatar_url: str = ""):
    user = User(
        role="job_provider",
        name=name,
        email=email,
        phone="+91 80 4000 1200",
        avatar_url=avatar_url,
        password_hash=hash_password(DEMO_PASSWORD),
        headline=headline,
        bio=bio,
        created_at=created_at,
    )
    db.add(user)
    db.flush()
    profile = ProviderProfile(
        user_id=user.id,
        company_name=company,
        industry=industry,
        website_url=website,
        company_size=size,
        location=location,
        is_verified=verified,
        verified_at=created_at if verified else None,
    )
    db.add(profile)
    _add_interests(db, user.id, interests)
    return user, profile


def _ensure_gmail_demo_account(db, now: datetime) -> bool:
    """Create the Gmail test account idempotently so dual-OTP & Gmail-only flows work out of the box."""
    if db.scalars(select(User).where(User.email == GMAIL_DEMO_EMAIL)).first() is not None:
        return False
    gmail_user = User(
        role="job_seeker",
        name="Riya Verma",
        email=GMAIL_DEMO_EMAIL,
        phone="+91 98765 01234",
        password_hash=hash_password(GMAIL_DEMO_PASSWORD),
        headline="Full-Stack & AI Engineer | Gmail Verified Demo",
        bio="Gmail demo account with a saved mobile number for testing dual Email + Phone OTP login, forgot password, and layered security controls.",
        created_at=now - timedelta(days=10),
    )
    db.add(gmail_user)
    db.flush()
    _add_interests(db, gmail_user.id, ["Full-Stack", "AI/ML", "Cloud/DevOps"])
    db.add(
        SeekerProfile(
            user_id=gmail_user.id,
            college="NIT Surathkal",
            degree="B.Tech in Information Technology",
            grad_year=2026,
            portfolio_url="https://riyaverma.dev",
            github_url="https://github.com/riyaverma",
            skills_json=["Python", "SQL", "React", "TypeScript", "Docker", "AWS"],
        )
    )
    db.flush()
    return True


def _ensure_sample_feed(db, now: datetime) -> None:
    """Populate starter roles, career reels, showcase video, and 1 Quick Apply for out-of-the-box demos."""
    if (db.scalar(select(func.count(Job.id))) or 0) > 0:
        return
    technova = db.scalars(select(User).where(User.email == "recruiter@technova.dev")).first()
    cloudforge = db.scalars(select(User).where(User.email == "talent@cloudforge.dev")).first()
    aarav = db.scalars(select(User).where(User.email == "aarav@skillpulse.dev")).first()
    if technova is None:
        return

    jobs_spec = [
        (
            technova.id,
            "TechNova Labs",
            {
                "title": "Junior Data Analyst",
                "description": "Turn product and retail telemetry into decisions using SQL, Python, Power BI, and clear storytelling.",
                "domain_tag": "Data Analysis",
                "required_skills": ["SQL", "Python", "Excel", "Power BI", "Statistics"],
                "preferred_skills": ["PostgreSQL", "Data Visualization", "Pandas", "Communication"],
                "experience_level": "Entry level",
                "location": "Bengaluru, India (Hybrid)",
                "employment_type": "Full-time",
                "caption": "Inside TechNova Labs: how our Data Analysts turn live retail streams into dashboards.",
                "video_url": "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
            },
        ),
        (
            technova.id,
            "TechNova Labs",
            {
                "title": "Associate AI/ML Engineer",
                "description": "Build explainable semantic retrieval, ranking models, and FastAPI inference endpoints in Python.",
                "domain_tag": "AI/ML",
                "required_skills": ["Python", "Machine Learning", "PyTorch", "NLP", "Vector Databases"],
                "preferred_skills": ["LLMs", "MLOps", "Docker", "FastAPI", "Statistics"],
                "experience_level": "Entry level",
                "location": "Remote (India)",
                "employment_type": "Full-time",
                "caption": "60-second walkthrough of our Applied AI pod shipping vector ranking in production.",
                "video_url": "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4",
            },
        ),
    ]
    if cloudforge is not None:
        jobs_spec.append(
            (
                cloudforge.id,
                "CloudForge Systems",
                {
                    "title": "Cloud DevOps Engineer",
                    "description": "Automate Kubernetes deployments, CI/CD pipelines, and observability stacks on AWS.",
                    "domain_tag": "Cloud/DevOps",
                    "required_skills": ["Linux", "AWS", "Docker", "Kubernetes", "CI/CD"],
                    "preferred_skills": ["Terraform", "Python", "Prometheus", "Bash", "Git"],
                    "experience_level": "Entry to Mid level",
                    "location": "Hyderabad, India (Hybrid)",
                    "employment_type": "Full-time",
                    "caption": "Tour our CloudForge platform engineering team & zero-downtime release workflow.",
                    "video_url": "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4",
                },
            )
        )

    created_jobs: list[Job] = []
    created_reels: list[Reel] = []
    for idx, (provider_id, company_name, spec) in enumerate(jobs_spec):
        job = Job(
            provider_id=provider_id,
            title=spec["title"],
            description=spec["description"],
            domain_tag=spec["domain_tag"],
            required_skills_json=spec["required_skills"],
            preferred_skills_json=spec["preferred_skills"],
            experience_level=spec["experience_level"],
            location=spec["location"],
            employment_type=spec["employment_type"],
            created_at=now - timedelta(days=5 - idx),
        )
        job.job_vector = embed(build_job_corpus(job, company_name))
        db.add(job)
        db.flush()
        created_jobs.append(job)

        reel = Reel(
            author_id=provider_id,
            role_type="job_provider",
            linked_job_id=job.id,
            video_url=spec["video_url"],
            caption=spec["caption"],
            domain_tag=job.domain_tag,
            likes_count=14 - idx * 3,
            views_count=120 - idx * 20,
            shares_count=4 - idx,
            created_at=now - timedelta(days=4 - idx),
        )
        db.add(reel)
        db.flush()
        created_reels.append(reel)

    if aarav is not None and created_jobs:
        analysis, breakdown = snapshot_analysis(db, aarav, created_jobs[0], "quick_apply")
        db.add(
            Application(
                job_id=created_jobs[0].id,
                seeker_id=aarav.id,
                source_reel_id=created_reels[0].id,
                match_score=breakdown["total"],
                score_breakdown_json=breakdown,
                status="interview",
                applied_at=now - timedelta(days=2),
            )
        )
        db.add(
            ShowcaseVideo(
                seeker_id=aarav.id,
                title="Live Python + SQL Sales Pipeline Walkthrough",
                video_url="https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoy.mp4",
                skill_tags_json=["Python", "SQL", "Power BI"],
                status="showcase",
                notes="2-minute architecture & dashboard walkthrough for my capstone analytics pipeline.",
                created_at=now - timedelta(days=1),
            )
        )
        void_ref = analysis.id
        _ = void_ref


def seed(
    reset: bool = False,
    include_demo: bool = True,
    include_sample_feed: bool = False,
    company_demo_only: bool = False,
) -> None:
    if reset:
        Base.metadata.drop_all(bind=engine)
    init_db()
    if not include_demo:
        print("SkillPulse database initialized cleanly with no demo accounts.")
        return
    db = SessionLocal()
    try:
        now = datetime.now(timezone.utc)
        if (db.scalar(select(func.count(User.id))) or 0) > 0:
            changed = False if company_demo_only else _ensure_gmail_demo_account(db, now)
            if include_sample_feed:
                before_jobs = db.scalar(select(func.count(Job.id))) or 0
                _ensure_sample_feed(db, now)
                if (db.scalar(select(func.count(Job.id))) or 0) > before_jobs:
                    changed = True
            if changed:
                db.commit()
                print(f"Updated demo workspace ({GMAIL_DEMO_EMAIL} / sample feed ready).")
            else:
                print("SkillPulse data already exists. Use 'python -m app.seed --reset' to rebuild it.")
            return

        # --- Company demo account (always kept for platform showcase & seeker applications) ---
        _add_provider(
            db,
            email="recruiter@technova.dev",
            name="Priya Sharma",
            company="TechNova Labs",
            industry="Applied AI & Data Platforms",
            website="https://technova.example.com",
            size="180-250",
            location="Bengaluru, India",
            verified=True,
            headline="Talent Partner at TechNova Labs",
            bio="We build decision intelligence products for retail and fintech teams. Our early-career tracks pair every hire with a senior mentor and a real production problem.",
            interests=["Data Analysis", "AI/ML", "Full-Stack"],
            created_at=now - timedelta(days=40),
            avatar_url=TECHNOVA_AVATAR_URL,
        )
        if company_demo_only:
            db.flush()
            if include_sample_feed:
                _ensure_sample_feed(db, now)
            db.commit()
            print("SkillPulse workspace ready (Company demo account only).")
            return
        _add_provider(
            db,
            email="talent@cloudforge.dev",
            name="Arjun Rao",
            company="CloudForge Systems",
            industry="Cloud Infrastructure & Security",
            website="https://cloudforge.example.com",
            size="80-120",
            location="Hyderabad, India",
            verified=False,
            headline="Hiring Lead at CloudForge Systems",
            bio="CloudForge runs managed Kubernetes and a 24x7 security operations centre for growing SaaS companies. We are hiring builders for our platform and SOC teams.",
            interests=["Cloud/DevOps", "Cybersecurity", "Full-Stack"],
            created_at=now - timedelta(days=35),
        )

        # --- Sample job seeker with a real PDF resume ---
        resume_path = BACKEND_DIR / "seed_assets" / "sample_resume.pdf"
        if not resume_path.exists():
            raise FileNotFoundError(
                f"Missing sample resume at {resume_path}. Run: python seed_assets/build_sample_resume.py"
            )
        resume_bytes = resume_path.read_bytes()
        resume_text = extract_resume_text("sample_resume.pdf", resume_bytes)
        resume_url, _ = save_bytes("resumes", "sample_resume.pdf", resume_bytes)

        seeker_user = User(
            role="job_seeker",
            name="Aarav Mehta",
            email="aarav@skillpulse.dev",
            phone="+91 98765 43210",
            password_hash=hash_password(DEMO_PASSWORD),
            headline="Full-Stack Developer | Data & Cloud Enthusiast",
            bio="Final-year Computer Science student. I like messy data, fast APIs and interfaces that make work simpler. Looking for an entry-level role where I can ship with a strong team and keep learning.",
            created_at=now - timedelta(days=30),
        )
        db.add(seeker_user)
        db.flush()
        _add_interests(db, seeker_user.id, ["Full-Stack", "Data Analysis", "Cloud/DevOps"])
        db.add(
            SeekerProfile(
                user_id=seeker_user.id,
                college="Vellore Institute of Technology",
                degree="B.Tech in Computer Science",
                grad_year=2026,
                resume_url=resume_url,
                resume_text=resume_text,
                portfolio_url="https://aaravmehta.dev",
                github_url="https://github.com/aaravmehta",
                skills_json=taxonomy.normalize_skills(taxonomy.extract_skills(resume_text)),
            )
        )
        db.flush()

        # --- Two certificates: one verified, one pending review ---
        verified_material = "Aarav Mehta|Google Data Analytics|Coursera|GDA-2026-1187".encode("utf-8")
        db.add(
            Certification(
                seeker_id=seeker_user.id,
                title="Google Data Analytics Professional Certificate",
                issuer="Coursera",
                credential_id="GDA-2026-1187",
                verification_hash=sha256_hex([verified_material]),
                verification_url="https://coursera.org/verify/GDA-2026-1187",
                file_url="",
                file_name="",
                mapped_skills_json=["SQL", "Excel", "Power BI", "Data Visualization", "Statistics", "Python"],
                verified_status="verified",
                uploaded_at=now - timedelta(days=12),
                verified_at=now - timedelta(days=11),
            )
        )
        pending_material = "Aarav Mehta|AWS Certified Cloud Practitioner|AWS|AWS-CP-0417-9921".encode("utf-8")
        db.add(
            Certification(
                seeker_id=seeker_user.id,
                title="AWS Certified Cloud Practitioner",
                issuer="Amazon Web Services",
                credential_id="AWS-CP-0417-9921",
                verification_hash=sha256_hex([pending_material]),
                verification_url="https://aws.amazon.com/verification/AWS-CP-0417-9921",
                file_url="",
                file_name="",
                mapped_skills_json=["AWS", "Cloud Computing"],
                verified_status="pending_review",
                uploaded_at=now - timedelta(days=2),
                verified_at=None,
            )
        )

        _ensure_gmail_demo_account(db, now)
        if include_sample_feed:
            _ensure_sample_feed(db, now)
        db.commit()

        counts = {
            "companies": db.scalar(select(func.count(ProviderProfile.user_id))),
            "jobs": db.scalar(select(func.count(Job.id))),
            "reels": db.scalar(select(func.count(Reel.id))),
            "seekers": db.scalar(select(func.count(User.id)).where(User.role == "job_seeker")),
        }
        print("SkillPulse workspace ready.")
        print(f"  {counts}")
        print("  Demo accounts:")
        print(f"    Gmail Seeker:    {GMAIL_DEMO_EMAIL}  (password: {GMAIL_DEMO_PASSWORD}, phone: +91 98765 01234)")
        print("    Seeker:          aarav@skillpulse.dev     (password: demo1234)")
        print("    Verified org:    recruiter@technova.dev   (password: demo1234)")
        print("    Unverified org:  talent@cloudforge.dev    (password: demo1234)")
    finally:
        db.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Initialize SkillPulse database")
    parser.add_argument("--reset", action="store_true", help="Drop all tables before initializing")
    parser.add_argument("--demo", action="store_true", help="Also seed demo accounts for local testing")
    parser.add_argument("--sample-feed", action="store_true", help="Seed sample jobs, career reels, and showcase entries")
    args = parser.parse_args()
    seed(reset=args.reset, include_demo=args.demo, include_sample_feed=args.sample_feed)


if __name__ == "__main__":
    main()
