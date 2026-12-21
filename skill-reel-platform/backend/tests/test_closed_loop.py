import os
import shutil
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

TMP_DIR = Path(tempfile.mkdtemp(prefix="skillpulse-test-"))
DB_PATH = TMP_DIR / "test_skillpulse.db"
os.environ["DATABASE_URL"] = f"sqlite:///{DB_PATH.as_posix()}"
os.environ["UPLOAD_DIR"] = str(TMP_DIR / "uploads")
os.environ["EMBEDDING_API_URL"] = ""

from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import seed  # noqa: E402
from app.services import taxonomy  # noqa: E402
from tests.fixtures import seed_test_fixtures  # noqa: E402


def create_demo_content(client: TestClient) -> None:
    """Companies post jobs and reels through the API; the seeker applies through them."""
    provider = login(client, "recruiter@technova.dev")
    other_provider = login(client, "talent@cloudforge.dev")
    seeker = login(client, "aarav@skillpulse.dev")
    jobs_payload = [
        (
            provider,
            {
                "title": "Junior Data Analyst",
                "description": "Turn product and retail data into decisions with SQL, Python and Power BI.",
                "domain_tag": "Data Analysis",
                "required_skills": ["SQL", "Python", "Excel", "Power BI", "Statistics"],
                "preferred_skills": ["PostgreSQL", "Data Visualization", "Pandas", "Communication"],
                "experience_level": "Entry level",
                "location": "Bengaluru, India (Hybrid)",
                "employment_type": "Full-time",
            },
        ),
        (
            provider,
            {
                "title": "AI/ML Engineer (Associate)",
                "description": "Ship retrieval-augmented assistants and recommendation models with Python and PyTorch.",
                "domain_tag": "AI/ML",
                "required_skills": ["Python", "Machine Learning", "PyTorch", "NLP", "Vector Databases"],
                "preferred_skills": ["LLMs", "MLOps", "Docker", "FastAPI", "Statistics"],
                "experience_level": "Entry level",
                "location": "Remote (India)",
                "employment_type": "Full-time",
            },
        ),
        (
            other_provider,
            {
                "title": "Cloud DevOps Engineer",
                "description": "Operate and automate our managed Kubernetes platform with CI/CD and Terraform.",
                "domain_tag": "Cloud/DevOps",
                "required_skills": ["Linux", "AWS", "Docker", "Kubernetes", "CI/CD"],
                "preferred_skills": ["Terraform", "Python", "Prometheus", "Bash", "Git"],
                "experience_level": "Entry to Mid level",
                "location": "Hyderabad, India (Hybrid)",
                "employment_type": "Full-time",
            },
        ),
        (
            other_provider,
            {
                "title": "SOC Analyst L1",
                "description": "Monitor alerts, triage incidents and document response steps with SIEM tooling.",
                "domain_tag": "Cybersecurity",
                "required_skills": ["Network Security", "SIEM", "SOC", "Incident Response", "Linux"],
                "preferred_skills": ["OWASP", "IAM", "Python", "Cloud Security", "Communication"],
                "experience_level": "Entry level",
                "location": "Hyderabad, India (On-site)",
                "employment_type": "Full-time",
            },
        ),
    ]
    jobs = []
    for headers, payload in jobs_payload:
        response = client.post("/api/jobs", headers=headers, json=payload)
        assert response.status_code == 201, response.text
        jobs.append(response.json())

    reels_spec = [
        (provider, 0, "Data Analysis", "A day with the TechNova data team. We are hiring a Junior Data Analyst."),
        (provider, 1, "AI/ML", "Inside our applied AI pod: how an associate engineer ships a retrieval assistant."),
        (other_provider, 2, "Cloud/DevOps", "60-second tour of the CloudForge control room."),
        (other_provider, 3, "Cybersecurity", "What a first-week SOC shift feels like at CloudForge."),
    ]
    reels = []
    for headers, job_index, domain, caption in reels_spec:
        response = client.post(
            "/api/reels",
            headers=headers,
            data={
                "linked_job_id": str(jobs[job_index]["id"]),
                "caption": caption,
                "domain_tag": domain,
                "video_url": f"https://example.com/demo/reel-{job_index + 1}.mp4",
            },
        )
        assert response.status_code == 201, response.text
        reels.append(response.json())

    applied = {}
    for index in range(3):
        response = client.post(f"/api/reels/{reels[index]['id']}/apply", headers=seeker)
        assert response.status_code == 200, response.text
        applied[index] = response.json()["application"]

    status = client.patch(
        f"/api/jobs/{jobs[0]['id']}/applicants/{applied[0]['id']}",
        headers=provider,
        json={"status": "interview"},
    )
    assert status.status_code == 200, status.text

    rejected = client.post(
        "/api/ai/rejections",
        headers=seeker,
        json={
            "application_id": applied[2]["id"],
            "company_name": "CloudForge Systems",
            "tags": ["Cloud"],
            "notes": "Could not explain how pods recover during a node failure. CI/CD and Linux answers were solid.",
        },
    )
    assert rejected.status_code == 201, rejected.text


@pytest.fixture(scope="module")
def client():
    prev = settings.otp_dev_mode
    settings.otp_dev_mode = True
    try:
        with TestClient(app) as test_client:
            seed_test_fixtures(reset=True)
            create_demo_content(test_client)
            yield test_client
    finally:
        settings.otp_dev_mode = prev
    shutil.rmtree(TMP_DIR, ignore_errors=True)


def login(client: TestClient, email: str, password: str = "demo1234") -> dict:
    response = client.post("/api/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def job_by_title(client: TestClient, headers: dict, title: str) -> dict:
    response = client.get("/api/jobs", headers=headers)
    assert response.status_code == 200
    return next(item for item in response.json()["items"] if item["title"] == title)


def latest_for_job(client: TestClient, headers: dict, job_id: int) -> dict:
    response = client.get(f"/api/ai/latest?job_id={job_id}", headers=headers)
    assert response.status_code == 200
    return response.json()["analysis"]


def test_seed_demo_data_and_health(client):
    health = client.get("/api/health").json()
    assert health["status"] == "ok"
    assert health["vector_mode"] == "sqlite-json-fallback"
    seeker = login(client, "aarav@skillpulse.dev")
    jobs = client.get("/api/jobs", headers=seeker).json()
    assert len(jobs["items"]) == 4
    reels = client.get("/api/reels", headers=seeker).json()
    assert len(reels["items"]) == 4
    provider = login(client, "recruiter@technova.dev")
    directory = client.get("/api/directory", headers=provider).json()
    assert len(directory["companies"]) == 2
    assert len(directory["candidates"]) == 2
    assert {company["company_name"] for company in directory["companies"]} == {
        "TechNova Labs",
        "CloudForge Systems",
    }
    profile = client.get("/api/auth/me", headers=seeker).json()
    assert profile["seeker_profile"]["resume_url"].endswith(".pdf")
    assert profile["seeker_profile"]["skills"]
    # At least one seeded role reaches the High Match filter.
    assert job_by_title(client, seeker, "Junior Data Analyst")["match_score"] >= 75


def test_strict_rbac_seeker_ai_is_forbidden_for_providers(client):
    provider = login(client, "recruiter@technova.dev")
    forbidden = [
        client.get("/api/ai/history", headers=provider),
        client.get("/api/ai/latest", headers=provider),
        client.get("/api/ai/domain-ranker", headers=provider),
        client.get("/api/ai/rejections", headers=provider),
        client.get("/api/ai/roadmap", headers=provider),
        client.post("/api/ai/analyze", headers=provider, json={"job_id": 1}),
        client.post("/api/ai/what-if", headers=provider, json={"job_id": 1, "extra_skills": ["Docker"]}),
        client.post(
            "/api/ai/rejections",
            headers=provider,
            json={"job_id": 1, "tags": ["SQL"], "notes": "provider should not log this"},
        ),
        client.get("/api/certifications", headers=provider),
        client.get("/api/applications/me", headers=provider),
    ]
    for response in forbidden:
        assert response.status_code == 403, f"{response.request.url} -> {response.status_code} {response.text}"

    seeker = login(client, "aarav@skillpulse.dev")
    assert client.get("/api/jobs/1/applicants", headers=seeker).status_code == 403
    valid_job = {
        "title": "Seeker cannot post this role",
        "domain_tag": "Full-Stack",
        "required_skills": ["React"],
    }
    assert client.post("/api/jobs", headers=seeker, json=valid_job).status_code == 403
    assert client.post("/api/reels/1/apply", headers=provider).status_code == 403
    # Seekers do not receive candidate profiles.
    assert client.get("/api/directory", headers=seeker).json()["candidates"] == []


def test_taxonomy_alias_normalization_and_explainable_weights(client):
    assert taxonomy.normalize_skill("k8s") == "Kubernetes"
    assert taxonomy.normalize_skill("postgres") == "PostgreSQL"
    assert set(taxonomy.normalize_skills(["postgres", "K8s", "js", "reactjs"])) == {
        "PostgreSQL",
        "Kubernetes",
        "JavaScript",
        "React",
    }
    seeker = login(client, "aarav@skillpulse.dev")
    job = job_by_title(client, seeker, "Junior Data Analyst")
    breakdown = job["match_breakdown"]
    assert breakdown["weights"] == {
        "hard_skills": 0.50,
        "semantic": 0.25,
        "verified_credentials": 0.15,
        "rejection_loop": 0.10,
    }
    components = breakdown["components"]
    total = sum(component["weighted"] for component in components.values())
    assert abs(total - breakdown["total"]) <= 0.11
    assert 0.0 <= breakdown["total"] <= 100.0
    assert components["rejection_loop"]["weighted"] <= 10.0
    assert components["verified_credentials"]["weighted"] <= 15.0
    assert set(components.keys()) == {"hard_skills", "semantic", "verified_credentials", "rejection_loop"}


def test_reels_interactions_and_quick_apply_pipeline(client):
    seeker = login(client, "aarav@skillpulse.dev")
    reels = client.get("/api/reels", headers=seeker).json()["items"]
    top = reels[0]
    assert top["is_verified_recruiter"] is True
    assert top["match_score"] is not None
    assert any(not reel["is_verified_recruiter"] for reel in reels)

    like = client.post(f"/api/reels/{top['id']}/like", headers=seeker).json()
    assert like["liked"] is True
    unlike = client.post(f"/api/reels/{top['id']}/like", headers=seeker).json()
    assert unlike["liked"] is False

    interest = client.post(f"/api/reels/{top['id']}/interest", headers=seeker).json()
    assert interest["saved_interest"] is True

    comment = client.post(f"/api/reels/{top['id']}/comments", headers=seeker, json={"text": "Strong team culture."})
    assert comment.status_code == 201
    assert comment.json()["comments_count"] >= 1
    assert comment.json()["comments"][-1]["text"] == "Strong team culture."

    share = client.post(f"/api/reels/{top['id']}/share", headers=seeker).json()
    assert share["shares_count"] >= 1

    soc_reel = next(reel for reel in reels if reel["linked_job"]["title"] == "SOC Analyst L1")
    first = client.post(f"/api/reels/{soc_reel['id']}/apply", headers=seeker)
    assert first.status_code == 200
    assert first.json()["already_applied"] is False
    body = first.json()["application"]
    assert body["status"] == "quick_applied"
    assert body["source_reel_id"] == soc_reel["id"]
    second = client.post(f"/api/reels/{soc_reel['id']}/apply", headers=seeker)
    assert second.json()["already_applied"] is True

    pipeline = client.get("/api/applications/me", headers=seeker).json()["items"]
    statuses = {app["job"]["title"]: app["status"] for app in pipeline}
    assert statuses["Junior Data Analyst"] == "interview"
    assert statuses["AI/ML Engineer (Associate)"] == "quick_applied"
    assert statuses["Cloud DevOps Engineer"] == "rejected"
    assert statuses["SOC Analyst L1"] == "quick_applied"
    rejected = next(app for app in pipeline if app["status"] == "rejected")
    assert rejected["rejection_logged"] is True
    assert rejected["latest_rejection"]["rejection_tags"] == ["Cloud"]


def test_what_if_simulator_previews_jump_without_persisting(client):
    seeker = login(client, "aarav@skillpulse.dev")
    cloud = job_by_title(client, seeker, "Cloud DevOps Engineer")
    before_history = client.get("/api/ai/history", headers=seeker).json()["total"]
    response = client.post(
        "/api/ai/what-if",
        headers=seeker,
        json={"job_id": cloud["id"], "extra_skills": ["k8s", "Terraform", "Prometheus", "Bash"]},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["persisted"] is False
    assert data["extra_skills"] == ["Kubernetes", "Terraform", "Prometheus", "Bash"]
    assert data["delta"] > 15
    assert data["after"]["total"] > data["before"]["total"]
    assert "Kubernetes" not in data["after"]["breakdown"]["missing_skills"]
    assert client.get("/api/ai/history", headers=seeker).json()["total"] == before_history


def test_analysis_ranker_and_cold_start(client):
    seeker = login(client, "aarav@skillpulse.dev")
    analyzer = client.post("/api/ai/analyze", headers=seeker, json={"job_id": 1})
    assert analyzer.status_code == 200
    analysis = analyzer.json()["analysis"]
    assert analysis["trigger"] == "manual"
    assert analysis["score_breakdown"]["weights"]["hard_skills"] == 0.5
    assert analysis["formula_snapshot"]["formula"].startswith("0.50*Hard")
    assert analysis["matched_skills"]

    ranker = client.get("/api/ai/domain-ranker", headers=seeker).json()
    assert len(ranker["ranking"]) == 5
    assert abs(sum(row["probability"] for row in ranker["ranking"]) - 100.0) <= 0.6
    assert ranker["ranking"][0]["domain"] in {"Data Analysis", "Full-Stack", "AI/ML", "Cloud/DevOps"}

    # New user with no resume: cold start must use the Interest Matrix + degree immediately.
    reg_otp = client.post(
        "/api/auth/register/otp",
        json={
            "role": "job_seeker",
            "name": "Cold Start Candidate",
            "email": "coldstart@gmail.com",
            "phone": "+91 98111 22334",
            "password": "StrongPass@123",
        },
    )
    assert reg_otp.status_code == 200, reg_otp.text
    register = client.post(
        "/api/auth/register",
        json={
            "role": "job_seeker",
            "name": "Cold Start Candidate",
            "email": "coldstart@gmail.com",
            "phone": "+91 98111 22334",
            "password": "StrongPass@123",
            "email_code": reg_otp.json()["dev_email_code"],
            "phone_code": "",
            "headline": "Aspiring security analyst",
            "bio": "Looking for a first SOC role.",
            "interests": ["Cybersecurity"],
            "college": "State Engineering College",
            "degree": "B.Sc. in Computer Science",
            "grad_year": 2026,
        },
    )
    assert register.status_code == 201, register.text
    cold_headers = {"Authorization": f"Bearer {register.json()['access_token']}"}
    analyzed = client.post("/api/ai/analyze", headers=cold_headers, json={"job_id": 4})
    assert analyzed.status_code == 200
    cold_breakdown = analyzed.json()["analysis"]["score_breakdown"]
    assert cold_breakdown["cold_start"] is True
    assert "Interest Matrix" in cold_breakdown["cold_start_basis"]
    assert cold_breakdown["components"]["semantic"]["score"] > 0
    cold_rank = client.get("/api/ai/domain-ranker", headers=cold_headers).json()
    assert cold_rank["top_domain"] == "Cybersecurity"
    assert cold_rank["ranking"][0]["interest_signal"] == 1.0


def test_rejection_log_then_certificate_recovers_score_and_roadmap(client):
    seeker = login(client, "aarav@skillpulse.dev")
    soc = job_by_title(client, seeker, "SOC Analyst L1")
    pipeline = client.get("/api/applications/me", headers=seeker).json()["items"]
    soc_app = next((app for app in pipeline if app["job_id"] == soc["id"]), None)
    if soc_app is None:
        reels = client.get("/api/reels", headers=seeker).json()["items"]
        soc_reel = next(reel for reel in reels if reel["linked_job_id"] == soc["id"])
        applied = client.post(f"/api/reels/{soc_reel['id']}/apply", headers=seeker)
        assert applied.status_code == 200, applied.text
        pipeline = client.get("/api/applications/me", headers=seeker).json()["items"]
        soc_app = next(app for app in pipeline if app["job_id"] == soc["id"])
    before = latest_for_job(client, seeker, soc["id"])["match_score"]

    logged = client.post(
        "/api/ai/rejections",
        headers=seeker,
        json={
            "application_id": soc_app["id"],
            "company_name": "CloudForge Systems",
            "tags": ["Communication"],
            "notes": "Answers were technically correct but the incident walkthrough was hard to follow.",
        },
    )
    assert logged.status_code == 201, logged.text
    data = logged.json()
    assert data["log"]["rejection_tags"] == ["Communication"]
    assert data["application"]["status"] == "rejected"
    after_rejection = data["analysis"]["match_score"]
    assert after_rejection < before
    assert data["analysis"]["trigger"] == "rejection_feedback"
    assert data["analysis"]["id"] == data["log"]["analysis_id"]
    assert data["log"]["weight_adjustments"]["effective_adjustment"] < 0.5
    roadmap = data["log"]["updated_roadmap"]
    comm_step = next(step for step in roadmap if step["skill"] == "Communication")
    assert comm_step["priority"] == "critical"
    assert comm_step["status"] == "pending"
    assert "Communication" in [tag["tag"] for tag in data["log"]["weight_adjustments"]["tag_impacts"]]

    # Self-declared first: status must be visible and must not be upgradeable without credential ID.
    self_declared = client.post(
        "/api/certifications",
        headers=seeker,
        data={
            "title": "Public Speaking Basics",
            "issuer": "Open Learning",
            "mapped_skills": "Communication",
            "declaration_type": "self_declared",
        },
    )
    assert self_declared.status_code == 201, self_declared.text
    assert self_declared.json()["certificate"]["verified_status"] == "self_declared"
    can_verify = client.post(f"/api/certifications/{self_declared.json()['certificate']['id']}/verify", headers=seeker)
    assert can_verify.status_code == 400

    # Upload for review: pending_review gives partial recovery and syncs snapshots automatically.
    uploaded = client.post(
        "/api/certifications",
        headers=seeker,
        data={
            "title": "Communication for Technical Teams",
            "issuer": "SkillPulse Academy",
            "credential_id": "COMM-2026-0042",
            "verification_url": "https://academy.skillpulse.dev/verify/COMM-2026-0042",
            "mapped_skills": "Communication, Cloud Security",
            "declaration_type": "upload",
        },
    )
    assert uploaded.status_code == 201, uploaded.text
    cert = uploaded.json()["certificate"]
    assert cert["verified_status"] == "pending_review"
    assert len(cert["verification_hash"]) == 64
    assert cert["mapped_skills"] == ["Communication", "Cloud Security"]
    assert any(item["job_id"] == soc["id"] for item in uploaded.json()["sync"]["new_analyses"])
    pending_analysis = latest_for_job(client, seeker, soc["id"])
    assert pending_analysis["trigger"] == "certificate_sync"
    assert pending_analysis["match_score"] > after_rejection
    assert "Cloud Security" not in pending_analysis["missing_skills"]
    pending_step = next(step for step in pending_analysis["ai_recommendations"] if step["skill"] == "Communication")
    assert pending_step["status"] == "recovering"

    # Verification upgrades the credential and recovers the feedback component further.
    verified = client.post(f"/api/certifications/{cert['id']}/verify", headers=seeker)
    assert verified.status_code == 200, verified.text
    assert verified.json()["certificate"]["verified_status"] == "verified"
    assert verified.json()["certificate"]["verified_at"]
    verified_analysis = latest_for_job(client, seeker, soc["id"])
    assert verified_analysis["trigger"] == "certificate_verified"
    assert verified_analysis["match_score"] > pending_analysis["match_score"]
    verified_step = next(step for step in verified_analysis["ai_recommendations"] if step["skill"] == "Communication")
    assert verified_step["status"] == "recovered"
    assert verified_analysis["score_breakdown"]["components"]["rejection_loop"]["score"] > 0.5

    # Public credential verification link works without auth.
    public = client.get(f"/api/verify/{cert['verification_hash']}")
    assert public.status_code == 200
    assert public.json()["hash_valid"] is True
    assert public.json()["verified_status"] == "verified"
    assert public.json()["credential_id_last4"] == "0042"


def test_certificate_sync_removes_missing_skill_and_resume_upload_updates_scores(client):
    seeker = login(client, "aarav@skillpulse.dev")
    cloud = job_by_title(client, seeker, "Cloud DevOps Engineer")
    before_cert = latest_for_job(client, seeker, cloud["id"])
    assert "Kubernetes" in before_cert["missing_skills"]

    uploaded = client.post(
        "/api/certifications",
        headers=seeker,
        data={
            "title": "Certified Kubernetes Administrator",
            "issuer": "Cloud Native Academy",
            "credential_id": "CKA-2026-7781",
            "verification_url": "https://academy.example.com/verify/CKA-2026-7781",
            "mapped_skills": "k8s",
        },
    )
    assert uploaded.status_code == 201, uploaded.text
    pending_cert = uploaded.json()["certificate"]
    assert pending_cert["mapped_skills"] == ["Kubernetes"]  # alias normalization
    assert pending_cert["verified_status"] == "pending_review"
    pending_analysis = latest_for_job(client, seeker, cloud["id"])
    assert pending_analysis["match_score"] > before_cert["match_score"]
    assert "Kubernetes" not in pending_analysis["missing_skills"]
    assert pending_analysis["score_breakdown"]["components"]["rejection_loop"]["score"] > 0.32

    verified = client.post(f"/api/certifications/{pending_cert['id']}/verify", headers=seeker)
    assert verified.status_code == 200
    verified_analysis = latest_for_job(client, seeker, cloud["id"])
    assert verified_analysis["match_score"] > pending_analysis["match_score"]
    assert verified_analysis["trigger"] == "certificate_verified"

    # Resume upload: parser extracts aliases and the closed loop snapshots the selected target job.
    resume_text = (
        "AARAV MEHTA\nCloud and platform projects\nSkills: Terraform, Kubernetes, Prometheus, Bash, "
        "System Design, SQL, Python\nBuilt monitoring labs and automated infrastructure with Terraform.\n"
    )
    resume = client.post(
        "/api/ai/resume",
        headers=seeker,
        files={"file": ("aarav_platform_resume.txt", resume_text.encode("utf-8"), "text/plain")},
        data={"job_id": str(cloud["id"])},
    )
    assert resume.status_code == 200, resume.text
    resume_payload = resume.json()
    assert "Terraform" in resume_payload["parsed_skills"]
    assert "Kubernetes" in resume_payload["parsed_skills"]
    assert resume_payload["analysis"]["trigger"] == "resume_upload"
    assert resume_payload["analysis"]["match_score"] > verified_analysis["match_score"]
    assert "Terraform" not in resume_payload["analysis"]["missing_skills"]
    assert resume_payload["resume_url"].startswith("/uploads/resumes/")

    history = client.get(f"/api/ai/history?job_id={cloud['id']}", headers=seeker).json()
    triggers = [item["trigger"] for item in history["items"]]
    assert "certificate_sync" in triggers and "certificate_verified" in triggers and "resume_upload" in triggers
    assert history["items"][0]["match_score"] >= history["items"][1]["match_score"]


def test_provider_jobs_studio_applicants_and_verification(client):
    provider = login(client, "recruiter@technova.dev")
    other_provider = login(client, "talent@cloudforge.dev")
    seeker = login(client, "aarav@skillpulse.dev")

    created = client.post(
        "/api/jobs",
        headers=provider,
        json={
            "title": "Platform Engineer (Graduate)",
            "description": "Build internal developer platform features with Kubernetes and PostgreSQL.",
            "domain_tag": "Cloud/DevOps",
            "required_skills": ["k8s", "postgres"],
            "preferred_skills": ["Docker", "GitOps"],
            "experience_level": "Entry level",
            "location": "Remote",
            "employment_type": "Full-time",
        },
    )
    assert created.status_code == 201, created.text
    job = created.json()
    assert job["required_skills"] == ["Kubernetes", "PostgreSQL"]
    assert job["company"]["is_verified"] is True

    # A provider cannot create a reel linked to another company's job.
    not_mine = client.post(
        "/api/reels",
        headers=provider,
        data={"linked_job_id": "3", "caption": "Wrong company job", "video_url": "https://example.com/v.mp4"},
    )
    assert not_mine.status_code == 404

    reel = client.post(
        "/api/reels",
        headers=provider,
        data={
            "linked_job_id": str(job["id"]),
            "caption": "Meet the platform team and the graduate project you would own in week one.",
            "video_url": "https://example.com/demo/platform-teaser.mp4",
            "domain_tag": "Cloud/DevOps",
        },
    )
    assert reel.status_code == 201, reel.text
    reel_id = reel.json()["id"]
    assert reel.json()["linked_job_id"] == job["id"]
    assert reel.json()["is_verified_recruiter"] is True

    # Other provider cannot approve or change this job's applicants.
    applied = client.post(f"/api/reels/{reel_id}/apply", headers=seeker)
    assert applied.status_code == 200, applied.text
    application_id = applied.json()["application"]["id"]

    applicants = client.get(f"/api/jobs/{job['id']}/applicants", headers=provider)
    assert applicants.status_code == 200
    row = applicants.json()["applicants"][0]
    assert row["match_score"] > 0
    assert set(row["read_only_breakdown"].keys()) == {"hard_skills", "semantic", "credentials", "rejection_loop"}
    assert row["score_breakdown"]["weights"]["hard_skills"] == 0.5
    assert "AI Resume" in applicants.json()["note"]

    assert client.get(f"/api/jobs/{job['id']}/applicants", headers=other_provider).status_code == 403
    assert (
        client.patch(
            f"/api/jobs/{job['id']}/applicants/{application_id}",
            headers=other_provider,
            json={"status": "shortlisted"},
        ).status_code
        == 403
    )
    updated = client.patch(
        f"/api/jobs/{job['id']}/applicants/{application_id}",
        headers=provider,
        json={"status": "shortlisted"},
    )
    assert updated.status_code == 200
    assert updated.json()["status"] == "shortlisted"

    seeker_pipeline = client.get("/api/applications/me", headers=seeker).json()["items"]
    tracked = next(app for app in seeker_pipeline if app["id"] == application_id)
    assert tracked["status"] == "shortlisted"
    assert tracked["job"]["title"] == "Platform Engineer (Graduate)"

    # Analytics count views/likes/Quick Applies and conversion.
    analytics = client.get("/api/profile/provider/analytics", headers=provider)
    assert analytics.status_code == 200
    totals = analytics.json()["totals"]
    assert totals["reels"] >= 3
    assert totals["quick_applies"] >= 1
    new_job_analytics = next(item for item in analytics.json()["jobs"] if item["job_id"] == job["id"])
    assert new_job_analytics["applicants"] == 1
    assert new_job_analytics["stages"]["shortlisted"] == 1

    # Provider quality gate: unverified company can complete demo verification.
    unverified_profile = client.get("/api/auth/me", headers=other_provider).json()
    assert unverified_profile["provider_profile"]["is_verified"] is False
    verified = client.post("/api/profile/provider/verify", headers=other_provider)
    assert verified.status_code == 200
    assert verified.json()["verified"] is True
    verified_filter = client.get("/api/directory?verified=true", headers=seeker).json()
    assert {company["company_name"] for company in verified_filter["companies"]} == {
        "TechNova Labs",
        "CloudForge Systems",
    }

    # Seeker directory filters work.
    high_match = client.get("/api/directory?high_match=true", headers=seeker).json()
    assert all(item["match_score"] >= 75 for item in high_match["jobs"])
    assert any(item["title"] == "Junior Data Analyst" for item in high_match["jobs"])
    active = client.get("/api/directory?active_reels=true&domain=Cybersecurity", headers=seeker).json()
    assert any(company["company_name"] == "CloudForge Systems" for company in active["companies"])

    # Editable job requirements recalculate stored applicant match score.
    before_score = next(
        item["match_score"]
        for item in client.get(f"/api/jobs/{job['id']}/applicants", headers=provider).json()["applicants"]
        if item["id"] == application_id
    )
    edited = client.patch(
        f"/api/jobs/{job['id']}",
        headers=provider,
        json={"required_skills": ["k8s", "postgres", "Terraform", "Prometheus", "Bash"]},
    )
    assert edited.status_code == 200
    after_score = next(
        item["match_score"]
        for item in client.get(f"/api/jobs/{job['id']}/applicants", headers=provider).json()["applicants"]
        if item["id"] == application_id
    )
    assert after_score < before_score

    deleted = client.delete(f"/api/reels/{reel_id}", headers=provider)
    assert deleted.status_code == 200
    assert client.delete(f"/api/reels/{reel_id}", headers=provider).status_code == 404


def test_showcase_log_and_profile_update(client):
    seeker = login(client, "aarav@skillpulse.dev")
    showcase = client.post(
        "/api/certifications/showcase",
        headers=seeker,
        data={
            "title": "Campus Insights Hub demo",
            "skill_tags": "postgres, powerbi, data visualization",
            "status": "showcase",
            "notes": "Two-minute walkthrough of the schema and insights.",
            "video_url": "https://example.com/showcase/campus-insights.mp4",
        },
    )
    assert showcase.status_code == 201, showcase.text
    assert showcase.json()["skill_tags"] == ["PostgreSQL", "Power BI", "Data Visualization"]

    profile = client.patch(
        "/api/profile/me",
        headers=seeker,
        json={"headline": "Full-Stack Developer | Data & Cloud", "interests": ["Data Analysis", "AI/ML"]},
    )
    assert profile.status_code == 200
    assert profile.json()["interests"] == ["Data Analysis", "AI/ML"]
    assert profile.json()["seeker_profile"]["showcase"][0]["title"] == "Campus Insights Hub demo"


def test_resume_field_readiness_and_profile_skill_ai_summary(client):
    seeker = login(client, "aarav@skillpulse.dev")
    provider = login(client, "recruiter@technova.dev")

    rank_before = client.get("/api/ai/domain-ranker", headers=seeker)
    assert rank_before.status_code == 200
    data_before = rank_before.json()
    assert len(data_before["ranking"]) == 5
    for row in data_before["ranking"]:
        assert 0.0 <= row["readiness_pct"] <= 100.0
        assert isinstance(row["matched_skills"], list)
        assert isinstance(row["missing_skills"], list)
    cyber_before = next(r["readiness_pct"] for r in data_before["ranking"] if r["domain"] == "Cybersecurity")

    resume_res = client.post(
        "/api/ai/resume",
        headers=seeker,
        files={
            "file": (
                "cyber_resume.txt",
                b"Network Security, SIEM, Incident Response, Linux, Python, Vulnerability Scanning.",
                "text/plain",
            )
        },
    )
    assert resume_res.status_code == 200, resume_res.text
    resume_payload = resume_res.json()
    assert "domain_ranker" in resume_payload
    cyber_after = next(
        r["readiness_pct"] for r in resume_payload["domain_ranker"]["ranking"] if r["domain"] == "Cybersecurity"
    )
    assert cyber_after > cyber_before

    cert_post = client.post(
        "/api/certifications",
        headers=seeker,
        data={
            "title": "Infosys Springboard Cyber Security Post",
            "issuer": "Infosys Springboard",
            "mapped_skills": "Network Security, SIEM, Python",
            "declaration_type": "upload",
        },
        files={"file": ("infosys.png", b"\x89PNG\r\n\x1a\nfake-cert-image-data", "image/png")},
    )
    assert cert_post.status_code == 201, cert_post.text

    # Upload a certificate mentioning Java & CSS without explicit mapped_skills -> auto-extracted
    java_css_post = client.post(
        "/api/certifications",
        headers=seeker,
        data={
            "title": "Responsive CSS and Core Java Programming Certificate",
            "issuer": "Coursera",
            "mapped_skills": "",
            "declaration_type": "upload",
        },
        files={"file": ("java_css_cert.png", b"\x89PNG\r\n\x1a\njava-css-cert", "image/png")},
    )
    assert java_css_post.status_code == 201, java_css_post.text
    assert set(["CSS", "Java"]).issubset(set(java_css_post.json()["certificate"]["mapped_skills"]))

    me = client.get("/api/auth/me", headers=seeker).json()
    summary = me["seeker_profile"]["skill_ai_summary"]
    assert summary["certificates_count"] >= 2
    assert summary["posts_analyzed"] >= 2
    assert len(summary["fields"]) == 5
    skill_names = {item["skill"] for item in summary["strong_skills"]}
    assert "Network Security" in skill_names
    assert "Java" in skill_names
    assert "CSS" in skill_names
    assert "Communication" not in skill_names  # Soft Core label excluded from technical skills card

    # Visiting company member also sees the seeker's technical skills strength summary
    visitor_profile = client.get(f"/api/social/profiles/{me['id']}", headers=provider)
    assert visitor_profile.status_code == 200, visitor_profile.text
    visitor_summary = visitor_profile.json()["skill_ai_summary"]
    assert visitor_summary["posts_analyzed"] == summary["posts_analyzed"]
    assert {item["skill"] for item in visitor_summary["strong_skills"]} >= {"Java", "CSS", "Network Security"}


def test_profile_avatar_then_cover_upload_preserves_both(client):
    seeker = login(client, "aarav@skillpulse.dev")
    avatar_res = client.post(
        "/api/profile/avatar",
        headers=seeker,
        files={"file": ("dp.png", b"\x89PNG\r\n\x1a\ndp-image-bytes", "image/png")},
    )
    assert avatar_res.status_code == 200, avatar_res.text
    saved_avatar = avatar_res.json()["user"]["avatar_url"]
    assert saved_avatar

    cover_res = client.post(
        "/api/profile/cover",
        headers=seeker,
        data={"preserve_avatar_url": saved_avatar},
        files={"file": ("cover.png", b"\x89PNG\r\n\x1a\ncover-image-bytes", "image/png")},
    )
    assert cover_res.status_code == 200, cover_res.text
    user_after_cover = cover_res.json()["user"]
    assert user_after_cover["avatar_url"] == saved_avatar
    assert user_after_cover["cover_url"]

    avatar_again = client.post(
        "/api/profile/avatar",
        headers=seeker,
        data={"preserve_cover_url": user_after_cover["cover_url"]},
        files={"file": ("dp2.png", b"\x89PNG\r\n\x1a\ndp2-image-bytes", "image/png")},
    )
    assert avatar_again.status_code == 200, avatar_again.text
    assert avatar_again.json()["user"]["cover_url"] == user_after_cover["cover_url"]
    assert avatar_again.json()["user"]["avatar_url"] != saved_avatar


def test_clean_seed_starts_empty():
    seed(reset=True)
    from sqlalchemy import func, select
    from app.database import SessionLocal
    from app.models import Job, Reel, User

    with SessionLocal() as db:
        assert (db.scalar(select(func.count(User.id))) or 0) == 0
        assert (db.scalar(select(func.count(Job.id))) or 0) == 0
        assert (db.scalar(select(func.count(Reel.id))) or 0) == 0
