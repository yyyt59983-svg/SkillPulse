"""Isolated test-only fixtures so runtime app.seed stays 100% free of demo accounts."""

from datetime import datetime, timedelta, timezone

from app.database import Base, SessionLocal, engine, init_db
from app.models import Certification, ProviderProfile, SeekerProfile, User, UserInterest
from app.security import hash_password, sha256_hex
from app.services import taxonomy

TEST_PASSWORD = "demo1234"
GMAIL_TEST_EMAIL = "riyaverma.demo@gmail.com"
GMAIL_TEST_PASSWORD = "Demo@2026"

SAMPLE_RESUME_TEXT = "\n".join([
    "AARAV MEHTA",
    "Full-Stack Developer | Data & Cloud Enthusiast",
    "Bengaluru, India  |  aarav@skillpulse.dev  |  +91 98765 43210",
    "github.com/aaravmehta  |  aaravmehta.dev",
    "SUMMARY",
    "Computer Science senior who builds reliable web products and turns data into clear decisions.",
    "Comfortable across the stack: Python and SQL for data, React and TypeScript for interfaces,",
    "FastAPI for APIs, and AWS with Docker for delivery.",
    "TECHNICAL SKILLS",
    "Languages: Python, JavaScript, TypeScript, SQL",
    "Data: PostgreSQL, Excel, Power BI, Pandas",
    "Web: React, Next.js, Node.js, Express, FastAPI, REST APIs, HTML, CSS, Tailwind CSS",
    "Cloud & Tools: AWS, Docker, Linux, Git, GitHub Actions, CI/CD",
    "AI/ML: Machine Learning, Scikit-learn, NLP",
    "EXPERIENCE",
    "Data Analytics Intern - Northstar Retail (May 2025 to Jul 2025)",
    "Built SQL reports in PostgreSQL for weekly sales reviews and cleaned messy order data with Pandas.",
    "Created Power BI views that helped category managers track stock turnover.",
    "Web Development Intern - Kite Labs (Dec 2024 to Feb 2025)",
    "Shipped reusable React and TypeScript components for a customer support portal.",
    "Added REST API endpoints in FastAPI and automated checks in GitHub Actions.",
    "PROJECTS",
    "Campus Insights Hub - PostgreSQL, SQL, Python, Power BI",
    "Designed a normalized schema, wrote analytical SQL queries and published a placement trends report.",
    "SkillSwap - React, Node.js, Express, Docker",
    "Built a peer learning marketplace with profiles, search and a containerized local setup.",
    "EDUCATION",
    "Vellore Institute of Technology - B.Tech in Computer Science (2022 to 2026)",
    "CGPA: 8.7 / 10  |  Coursework: Machine Learning, Statistics, DBMS, Operating Systems",
    "ADDITIONAL",
    "Google Data Analytics Professional Certificate (2026)",
    "AWS Certified Cloud Practitioner - exam scheduled",
    "Communication: volunteer coding mentor; I present project demos to 60+ students.",
])


def _add_interests(db, user_id: int, domains: list[str]) -> None:
    for domain in domains:
        db.add(UserInterest(user_id=user_id, domain_tag=domain))


def _add_provider(
    db,
    *,
    email: str,
    name: str,
    company: str,
    industry: str,
    website: str,
    size: str,
    location: str,
    verified: bool,
    headline: str,
    bio: str,
    interests: list[str],
    created_at: datetime,
) -> User:
    user = User(
        role="job_provider",
        name=name,
        email=email,
        phone="+91 80 4000 1200",
        password_hash=hash_password(TEST_PASSWORD),
        headline=headline,
        bio=bio,
        created_at=created_at,
    )
    db.add(user)
    db.flush()
    db.add(
        ProviderProfile(
            user_id=user.id,
            company_name=company,
            industry=industry,
            website_url=website,
            company_size=size,
            location=location,
            is_verified=verified,
            verified_at=created_at if verified else None,
        )
    )
    _add_interests(db, user.id, interests)
    return user


def seed_test_fixtures(reset: bool = True) -> None:
    """Create temporary isolated accounts solely for automated pytest runs."""
    if reset:
        Base.metadata.drop_all(bind=engine)
    init_db()
    with SessionLocal() as db:
        now = datetime.now(timezone.utc)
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

        seeker_user = User(
            role="job_seeker",
            name="Aarav Mehta",
            email="aarav@skillpulse.dev",
            phone="+91 98765 43210",
            password_hash=hash_password(TEST_PASSWORD),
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
                resume_url="/uploads/resumes/test_resume.pdf",
                resume_text=SAMPLE_RESUME_TEXT,
                portfolio_url="https://aaravmehta.dev",
                github_url="https://github.com/aaravmehta",
                skills_json=taxonomy.normalize_skills(taxonomy.extract_skills(SAMPLE_RESUME_TEXT)),
            )
        )
        db.flush()

        verified_material = b"Aarav Mehta|Google Data Analytics|Coursera|GDA-2026-1187"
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
        pending_material = b"Aarav Mehta|AWS Certified Cloud Practitioner|AWS|AWS-CP-0417-9921"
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

        gmail_user = User(
            role="job_seeker",
            name="Riya Verma",
            email=GMAIL_TEST_EMAIL,
            phone="+91 98765 01234",
            password_hash=hash_password(GMAIL_TEST_PASSWORD),
            headline="Full-Stack & AI Engineer",
            bio="Test seeker with saved Gmail and phone for dual-channel OTP testing.",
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
        db.commit()
