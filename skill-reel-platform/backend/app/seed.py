"""Idempotent baseline seed: demo accounts only.

No jobs, reels or company listings are pre-filled. Companies appear in the
directory and reels appear in the feed only after a company account posts one.
The seeded seeker starts with a profile, a PDF resume and two certificates.
"""

import argparse
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from .config import BACKEND_DIR
from .database import Base, SessionLocal, engine, init_db
from .models import Certification, ProviderProfile, SeekerProfile, User, UserInterest
from .security import hash_password, sha256_hex
from .services import taxonomy
from .services.parser import extract_resume_text
from .services.storage import save_bytes

DEMO_PASSWORD = "demo1234"
GMAIL_DEMO_EMAIL = "riyaverma.demo@gmail.com"
GMAIL_DEMO_PASSWORD = "Demo@2026"


def _add_interests(db, user_id: int, domains: list[str]) -> None:
    for domain in domains:
        db.add(UserInterest(user_id=user_id, domain_tag=domain))


def _add_provider(db, email: str, name: str, company: str, industry: str, website: str, size: str, location: str, verified: bool, headline: str, bio: str, interests: list[str], created_at: datetime):
    user = User(
        role="job_provider",
        name=name,
        email=email,
        phone="+91 80 4000 1200",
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


def seed(reset: bool = False, include_demo: bool = True) -> None:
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
            if _ensure_gmail_demo_account(db, now):
                db.commit()
                print(f"Added Gmail demo account: {GMAIL_DEMO_EMAIL} (password: {GMAIL_DEMO_PASSWORD})")
            else:
                print("SkillPulse data already exists. Use 'python -m app.seed --reset' to rebuild it.")
            return

        # --- Accounts: one verified company, one unverified company, one seeker ---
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
        )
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
        db.commit()

        counts = {
            "companies": db.scalar(select(func.count(ProviderProfile.user_id))),
            "jobs": 0,
            "reels": 0,
            "seekers": db.scalar(select(func.count(User.id)).where(User.role == "job_seeker")),
        }
        print("SkillPulse baseline data is ready (accounts only, no demo jobs or reels).")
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
    args = parser.parse_args()
    seed(reset=args.reset, include_demo=args.demo)


if __name__ == "__main__":
    main()
