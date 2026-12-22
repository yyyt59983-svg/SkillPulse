import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

TMP_DIR = Path(tempfile.mkdtemp(prefix="skillpulse-sec-test-"))
DB_PATH = TMP_DIR / "test_security.db"
os.environ["DATABASE_URL"] = f"sqlite:///{DB_PATH.as_posix()}"
os.environ["UPLOAD_DIR"] = str(TMP_DIR / "uploads")
os.environ["EMBEDDING_API_URL"] = ""

from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402
from app.middleware import rate_limiter  # noqa: E402
from tests.fixtures import seed_test_fixtures  # noqa: E402


@pytest.fixture(scope="module")
def client():
    prev = settings.otp_dev_mode
    settings.otp_dev_mode = True
    seed_test_fixtures(reset=True)
    rate_limiter.reset()
    try:
        with TestClient(app) as c:
            yield c
    finally:
        settings.otp_dev_mode = prev


def _register_gmail(client: TestClient, email: str, password: str = "SecurePass@2026", phone: str = "+91 98765 01234"):
    otp = client.post(
        "/api/auth/register/otp",
        json={
            "role": "job_seeker",
            "name": "Security Tester",
            "email": email,
            "phone": phone,
            "password": password,
        },
    )
    if otp.status_code != 200:
        return otp
    codes = otp.json()
    return client.post(
        "/api/auth/register",
        json={
            "role": "job_seeker",
            "name": "Security Tester",
            "email": email,
            "phone": phone,
            "password": password,
            "email_code": codes["dev_email_code"],
            "phone_code": "",
            "interests": ["Cybersecurity"],
            "college": "National Tech",
            "degree": "B.Tech CSE",
            "grad_year": 2026,
        },
    )


def test_gmail_only_and_strong_password_on_registration(client: TestClient):
    bad_domain = _register_gmail(client, "user@yahoo.com")
    assert bad_domain.status_code == 422
    assert "gmail" in bad_domain.json()["detail"].lower()

    weak_pw = _register_gmail(client, "weakpw@gmail.com", password="password123")
    assert weak_pw.status_code == 422

    ok = _register_gmail(client, "sec.tester@gmail.com", phone="+91 90000 00001")
    assert ok.status_code == 201, ok.text

    # Canonical Gmail alias (same local part without dots + +alias) must be blocked as duplicate.
    alias = _register_gmail(client, "sectester+work@gmail.com", phone="+91 90000 00099")
    assert alias.status_code == 409

    # Same phone number in a different format must be blocked as duplicate for another user.
    dup_phone = _register_gmail(client, "another.user@gmail.com", phone="9000000001")
    assert dup_phone.status_code == 409


def test_layered_password_change_and_token_revocation(client: TestClient):
    reg = _register_gmail(client, "layered.pw@gmail.com", password="FirstPass@2026", phone="+91 90000 00002")
    assert reg.status_code == 201
    token_1 = reg.json()["access_token"]
    headers_1 = {"Authorization": f"Bearer {token_1}"}

    # Second active session for the same user
    login_2 = client.post(
        "/api/auth/login",
        json={"email": "layered.pw@gmail.com", "password": "FirstPass@2026"},
    )
    assert login_2.status_code == 200
    headers_2 = {"Authorization": f"Bearer {login_2.json()['access_token']}"}

    # Wrong current password cannot request security OTP
    bad_otp_req = client.post(
        "/api/settings/security-otp",
        headers=headers_1,
        json={"purpose": "password_change", "current_password": "WrongPassword@1"},
    )
    assert bad_otp_req.status_code == 400

    # Valid Layer 2 request returns dev_code
    otp_req = client.post(
        "/api/settings/security-otp",
        headers=headers_1,
        json={"purpose": "password_change", "current_password": "FirstPass@2026"},
    )
    assert otp_req.status_code == 200, otp_req.text
    code = otp_req.json()["dev_code"]
    assert code and len(code) == 6

    # Attempting password change with wrong OTP fails
    bad_pw_change = client.post(
        "/api/settings/password",
        headers=headers_1,
        json={
            "current_password": "FirstPass@2026",
            "new_password": "SecondPass@2026",
            "otp_code": "000000" if code != "000000" else "999999",
        },
    )
    assert bad_pw_change.status_code == 400

    # Request fresh code after resetting or reuse valid code (if attempts < max, still valid)
    good_pw_change = client.post(
        "/api/settings/password",
        headers=headers_1,
        json={
            "current_password": "FirstPass@2026",
            "new_password": "SecondPass@2026",
            "otp_code": code,
        },
    )
    assert good_pw_change.status_code == 200, good_pw_change.text
    rotated_token = good_pw_change.json()["access_token"]
    assert rotated_token and rotated_token != token_1

    # Old sessions (both token_1 and login_2) must now be rejected immediately!
    assert client.get("/api/auth/me", headers=headers_1).status_code == 401
    assert client.get("/api/auth/me", headers=headers_2).status_code == 401

    # Rotated token works cleanly
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {rotated_token}"}).status_code == 200


def test_layered_account_email_change_gmail_only(client: TestClient):
    reg = _register_gmail(client, "acct.old@gmail.com", password="AcctPass@2026", phone="+91 90000 00003")
    assert reg.status_code == 201
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # Changing to non-Gmail must fail at security OTP and PATCH /account
    non_gmail_otp = client.post(
        "/api/settings/security-otp",
        headers=headers,
        json={
            "purpose": "account_change",
            "current_password": "AcctPass@2026",
            "target_email": "someone@outlook.com",
        },
    )
    assert non_gmail_otp.status_code == 422

    # Valid Gmail target issues security OTP
    gmail_otp = client.post(
        "/api/settings/security-otp",
        headers=headers,
        json={
            "purpose": "account_change",
            "current_password": "AcctPass@2026",
            "target_email": "acct.new@gmail.com",
        },
    )
    assert gmail_otp.status_code == 200, gmail_otp.text
    code = gmail_otp.json()["dev_code"]

    updated = client.patch(
        "/api/settings/account",
        headers=headers,
        json={
            "name": "Updated Security Tester",
            "email": "acct.new@gmail.com",
            "phone": "+91 9999900000",
            "current_password": "AcctPass@2026",
            "otp_code": code,
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["user"]["email"] == "acct.new@gmail.com"
    new_headers = {"Authorization": f"Bearer {updated.json()['access_token']}"}

    # Old token invalidated after email rotation
    assert client.get("/api/auth/me", headers=headers).status_code == 401
    sec = client.get("/api/settings/security", headers=new_headers)
    assert sec.status_code == 200
    assert sec.json()["is_gmail"] is True
    assert len(sec.json()["active_sessions"]) == 1
    assert any(log["event_type"] == "account_updated" for log in sec.json()["audit_logs"])


def test_login_lockout_logout_and_security_headers(client: TestClient):
    reg = _register_gmail(client, "lockout.user@gmail.com", password="LockPass@2026", phone="+91 90000 00004")
    assert reg.status_code == 201
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # Logout revokes current session immediately
    out = client.post("/api/auth/logout", headers=headers)
    assert out.status_code == 200
    assert client.get("/api/auth/me", headers=headers).status_code == 401

    # Security headers present
    health = client.get("/api/health")
    assert health.headers.get("x-content-type-options") == "nosniff"
    assert health.headers.get("x-frame-options") == "SAMEORIGIN"

    # 5 failed password attempts lock the account (6th returns 423)
    for _ in range(5):
        r = client.post("/api/auth/login", json={"email": "lockout.user@gmail.com", "password": "Wrong@Password1"})
        assert r.status_code == 401
    locked = client.post("/api/auth/login", json={"email": "lockout.user@gmail.com", "password": "LockPass@2026"})
    assert locked.status_code == 423


def test_sliding_window_rate_limiter_blocks_bursts():
    from app.middleware import SlidingWindowRateLimiter

    limiter = SlidingWindowRateLimiter(sensitive_limit=3, general_limit=5, window_seconds=60)
    for _ in range(3):
        allowed, _ = limiter.check("sensitive:1.2.3.4", 3)
        assert allowed is True
    blocked, retry_after = limiter.check("sensitive:1.2.3.4", 3)
    assert blocked is False
    assert retry_after >= 1


def test_forgot_password_dual_otp_and_gmail_demo_account(client: TestClient):
    # Seeded Gmail demo account can sign in and reset password via single Gmail Email OTP.
    demo_login = client.post("/api/auth/login", json={"email": "riyaverma.demo@gmail.com", "password": "Demo@2026"})
    assert demo_login.status_code == 200, demo_login.text
    old_headers = {"Authorization": f"Bearer {demo_login.json()['access_token']}"}

    fp_otp = client.post("/api/auth/forgot-password/otp", json={"identifier": "riyaverma.demo@gmail.com"})
    assert fp_otp.status_code == 200, fp_otp.text
    codes = fp_otp.json()
    assert len(codes["dev_email_code"]) == 6
    assert codes["dev_phone_code"] is None
    assert codes["verification_mode"] == "email_only"

    # Wrong email code fails reset.
    bad_reset = client.post(
        "/api/auth/forgot-password/reset",
        json={
            "identifier": "riyaverma.demo@gmail.com",
            "email_code": "000000" if codes["dev_email_code"] != "000000" else "111111",
            "phone_code": "",
            "new_password": "ResetPass@2026",
        },
    )
    assert bad_reset.status_code == 400

    # Valid email code resets password, rotates sessions, and allows login with the new password.
    reset_ok = client.post(
        "/api/auth/forgot-password/reset",
        json={
            "identifier": "riyaverma.demo@gmail.com",
            "email_code": codes["dev_email_code"],
            "phone_code": "",
            "new_password": "ResetPass@2026",
        },
    )
    assert reset_ok.status_code == 200, reset_ok.text
    assert client.get("/api/auth/me", headers=old_headers).status_code == 401
    new_login = client.post("/api/auth/login", json={"email": "riyaverma.demo@gmail.com", "password": "ResetPass@2026"})
    assert new_login.status_code == 200


def test_real_time_otp_mode_blocks_dev_code_when_unconfigured(client: TestClient, monkeypatch):
    monkeypatch.setattr(settings, "otp_dev_mode", False)
    monkeypatch.setattr(settings, "smtp_user", "")
    monkeypatch.setattr(settings, "smtp_password", "")
    monkeypatch.setattr(settings, "resend_api_key", "")
    monkeypatch.setattr(settings, "twilio_account_sid", "")
    monkeypatch.setattr(settings, "twilio_auth_token", "")
    monkeypatch.setattr(settings, "twilio_from", "")
    monkeypatch.setattr(settings, "firebase_api_key", "")
    monkeypatch.setattr(settings, "firebase_project_id", "")

    # Default local mode (otp_require_external=False): succeeds via backend terminal log, zero OTP leak in JSON.
    monkeypatch.setattr(settings, "otp_require_external", False)
    local_res = client.post(
        "/api/auth/register/otp",
        json={
            "role": "job_seeker",
            "name": "Real User",
            "email": "real.user@gmail.com",
            "phone": "+91 98111 44556",
            "password": "RealUser@2026",
        },
    )
    assert local_res.status_code == 200, local_res.text
    assert local_res.json()["dev_email_code"] is None
    assert local_res.json()["dev_phone_code"] is None
    assert local_res.json()["terminal_fallback"] is True

    # Strict mode (otp_require_external=True): fails closed with 502 when external providers are absent.
    monkeypatch.setattr(settings, "otp_require_external", True)
    strict_res = client.post(
        "/api/auth/register/otp",
        json={
            "role": "job_seeker",
            "name": "Real User Two",
            "email": "real.user.two@gmail.com",
            "phone": "+91 98111 44557",
            "password": "RealUser@2026",
        },
    )
    assert strict_res.status_code == 502
    assert "otp delivery failed" in strict_res.json()["detail"].lower()


def test_fast2sms_and_gmail_smtp_dispatch_for_any_user_phone(client: TestClient, monkeypatch):
    from app.services import notify

    sent = {"email": [], "sms": []}

    async def fake_smtp(to_email, subject, html, text):
        sent["email"].append(to_email)
        return None

    async def fake_fast2sms(to_phone, code):
        sent["sms"].append((to_phone, code))
        return None

    monkeypatch.setattr(notify, "_send_email", fake_smtp)
    monkeypatch.setattr(notify, "_send_fast2sms", fake_fast2sms)
    monkeypatch.setattr(settings, "otp_dev_mode", False)
    monkeypatch.setattr(settings, "otp_require_external", True)
    monkeypatch.setattr(settings, "smtp_user", "sender@gmail.com")
    monkeypatch.setattr(settings, "smtp_password", "app-pass-16-chars")
    monkeypatch.setattr(settings, "fast2sms_api_key", "fast2sms-test-key")
    monkeypatch.setattr(settings, "twilio_account_sid", "")

    res = client.post(
        "/api/auth/register/otp",
        json={
            "role": "job_seeker",
            "name": "Any User",
            "email": "any.other.user@gmail.com",
            "phone": "9845012345",
            "password": "AnyUser@2026",
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["channels"] == {"email": True, "sms": False}
    assert body["dev_email_code"] is None
    assert body["dev_phone_code"] is None
    assert sent["email"] == ["any.other.user@gmail.com"]


def test_email_only_and_authenticator_totp_without_sms_provider(client: TestClient, monkeypatch):
    import re
    from app.security import totp_code_at
    from app.services import notify

    sent_emails: list[tuple[str, str]] = []

    async def fake_smtp(to_email, subject, html, text):
        sent_emails.append((to_email, text or html))
        return None

    monkeypatch.setattr(notify, "_send_email", fake_smtp)
    monkeypatch.setattr(settings, "otp_dev_mode", False)
    monkeypatch.setattr(settings, "otp_require_external", True)
    monkeypatch.setattr(settings, "smtp_user", "sender@gmail.com")
    monkeypatch.setattr(settings, "smtp_password", "app-pass-16-chars")
    monkeypatch.setattr(settings, "resend_api_key", "")
    monkeypatch.setattr(settings, "twilio_account_sid", "")
    monkeypatch.setattr(settings, "twilio_auth_token", "")
    monkeypatch.setattr(settings, "twilio_from", "")
    monkeypatch.setattr(settings, "firebase_api_key", "")
    monkeypatch.setattr(settings, "firebase_project_id", "")
    monkeypatch.setattr(settings, "fast2sms_api_key", "")
    monkeypatch.setattr(settings, "sms_webhook_url", "")
    monkeypatch.setattr(settings, "firebase_api_key", "")
    monkeypatch.setattr(settings, "firebase_project_id", "")

    # 1. Registration with Gmail SMTP only (no SMS provider configured) -> email_only mode
    reg_payload = {
        "role": "job_seeker",
        "name": "Totp User",
        "email": "totp.user@gmail.com",
        "phone": "+919876543219",
        "password": "TotpUser@2026",
        "college": "RV College of Engineering",
        "degree": "B.E. Computer Science",
    }
    req_reg = client.post("/api/auth/register/otp", json=reg_payload)
    assert req_reg.status_code == 200, req_reg.text
    reg_body = req_reg.json()
    assert reg_body["verification_mode"] == "email_only"
    assert reg_body["channels"] == {"email": True, "sms": False}
    assert reg_body["dev_email_code"] is None
    assert reg_body["dev_phone_code"] is None

    reg_match = re.search(r"\b(\d{6})\b", sent_emails[-1][1])
    assert reg_match is not None
    email_otp = reg_match.group(1)
    done_reg = client.post(
        "/api/auth/register",
        json={**reg_payload, "email_code": email_otp, "phone_code": ""},
    )
    assert done_reg.status_code == 201, done_reg.text
    token = done_reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # 2. Setup and enable Authenticator App (TOTP) 2FA in settings
    setup_res = client.post(
        "/api/settings/totp/setup",
        headers=headers,
        json={"current_password": "TotpUser@2026"},
    )
    assert setup_res.status_code == 200, setup_res.text
    setup_data = setup_res.json()
    secret = setup_data["secret"]
    assert setup_data["issuer"] == "SkillPulse"
    assert "otpauth://totp/" in setup_data["otpauth_url"]

    enable_res = client.post(
        "/api/settings/totp/enable",
        headers=headers,
        json={"current_password": "TotpUser@2026", "code": totp_code_at(secret)},
    )
    assert enable_res.status_code == 200, enable_res.text
    assert enable_res.json()["enabled"] is True
    assert enable_res.json()["user"]["totp_enabled"] is True

    # 3. Login OTP now requires Gmail OTP + Authenticator TOTP (email_plus_totp)
    otp_req = client.post("/api/auth/otp/request", json={"identifier": "totp.user@gmail.com"})
    assert otp_req.status_code == 200, otp_req.text
    otp_req_body = otp_req.json()
    assert otp_req_body["verification_mode"] == "email_plus_totp"
    assert otp_req_body["channels"] == {"email": True, "sms": False}

    login_match = re.search(r"\b(\d{6})\b", sent_emails[-1][1])
    assert login_match is not None
    login_email_otp = login_match.group(1)

    wrong_totp = "000000" if totp_code_at(secret) != "000000" else "999999"
    bad_totp = client.post(
        "/api/auth/otp/verify",
        json={"identifier": "totp.user@gmail.com", "email_code": login_email_otp, "phone_code": wrong_totp},
    )
    assert bad_totp.status_code == 400

    good_totp = client.post(
        "/api/auth/otp/verify",
        json={
            "identifier": "totp.user@gmail.com",
            "email_code": login_email_otp,
            "phone_code": totp_code_at(secret),
        },
    )
    assert good_totp.status_code == 200, good_totp.text
    new_headers = {"Authorization": f"Bearer {good_totp.json()['access_token']}"}

    # 4. Disable TOTP in settings and confirm login reverts to email_only
    disable_res = client.post(
        "/api/settings/totp/disable",
        headers=new_headers,
        json={"current_password": "TotpUser@2026", "code": totp_code_at(secret)},
    )
    assert disable_res.status_code == 200, disable_res.text
    assert disable_res.json()["enabled"] is False
    assert disable_res.json()["user"]["totp_enabled"] is False

    otp_req_after = client.post("/api/auth/otp/request", json={"identifier": "totp.user@gmail.com"})
    assert otp_req_after.status_code == 200, otp_req_after.text
    assert otp_req_after.json()["verification_mode"] == "email_only"


def test_otp_setup_helper_and_health_readiness(client: TestClient, tmp_path, monkeypatch):
    from app.otp_setup import check_status, normalize_app_password, upsert_env_values

    assert normalize_app_password(" abcd efgh ijkl mnop ") == "abcdefghijklmnop"

    env_file = tmp_path / ".env"
    env_file.write_text("# Header\nSMTP_USER=\nSMTP_PASSWORD=\nOTP_REQUIRE_EXTERNAL=false\n", encoding="utf-8")
    assert check_status(env_file) == 2

    upsert_env_values(
        env_file,
        {
            "SMTP_USER": "sender@gmail.com",
            "SMTP_PASSWORD": normalize_app_password("aaaa bbbb cccc dddd"),
            "OTP_REQUIRE_EXTERNAL": "true",
            "FAST2SMS_API_KEY": "f2s-demo",
        },
    )
    saved = env_file.read_text(encoding="utf-8")
    assert "# Header" in saved
    assert "SMTP_USER=sender@gmail.com" in saved
    assert "SMTP_PASSWORD=aaaabbbbccccdddd" in saved
    assert "OTP_REQUIRE_EXTERNAL=true" in saved
    assert "FAST2SMS_API_KEY=f2s-demo" in saved
    assert check_status(env_file) == 0

    monkeypatch.setattr(settings, "smtp_user", "sender@gmail.com")
    monkeypatch.setattr(settings, "smtp_password", "aaaabbbbccccdddd")
    monkeypatch.setattr(settings, "fast2sms_api_key", "")
    monkeypatch.setattr(settings, "twilio_account_sid", "")
    monkeypatch.setattr(settings, "sms_webhook_url", "")

    health_res = client.get("/api/health")
    assert health_res.status_code == 200, health_res.text
    health = health_res.json()
    assert health["otp_email_configured"] is True
    assert health["otp_sms_configured"] is False


def test_firebase_phone_and_google_verification_flow(client: TestClient, monkeypatch):
    from datetime import datetime, timedelta, timezone
    import jwt
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.x509.oid import NameOID
    from app.services import firebase_auth

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "firebase-test")])
    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(private_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=5))
        .not_valid_after(now + timedelta(hours=1))
        .sign(private_key, hashes.SHA256())
    )
    cert_pem = cert.public_bytes(serialization.Encoding.PEM).decode("utf-8")

    monkeypatch.setattr(firebase_auth, "fetch_firebase_certs", lambda force_refresh=False: {"test-kid": cert_pem})
    monkeypatch.setattr(settings, "otp_dev_mode", False)
    monkeypatch.setattr(settings, "otp_require_external", True)
    monkeypatch.setattr(settings, "smtp_user", "")
    monkeypatch.setattr(settings, "smtp_password", "")
    monkeypatch.setattr(settings, "resend_api_key", "")
    monkeypatch.setattr(settings, "twilio_account_sid", "")
    monkeypatch.setattr(settings, "fast2sms_api_key", "")
    monkeypatch.setattr(settings, "sms_webhook_url", "")
    monkeypatch.setattr(settings, "firebase_api_key", "")
    monkeypatch.setattr(settings, "firebase_project_id", "")
    monkeypatch.setattr(settings, "firebase_api_key", "AIzaTestPublicKey")
    monkeypatch.setattr(settings, "firebase_auth_domain", "skillpulse-demo.firebaseapp.com")
    monkeypatch.setattr(settings, "firebase_project_id", "skillpulse-demo")
    monkeypatch.setattr(settings, "firebase_app_id", "1:123456:web:abcdef")

    meta_res = client.get("/api/meta")
    assert meta_res.status_code == 200
    assert meta_res.json()["firebase"]["enabled"] is True
    assert meta_res.json()["firebase"]["project_id"] == "skillpulse-demo"

    def make_fb_token(*, phone: str = "", email: str = "", verified: bool = False) -> str:
        ts = int(now.timestamp())
        payload = {
            "iss": "https://securetoken.google.com/skillpulse-demo",
            "aud": "skillpulse-demo",
            "sub": "fb-uid-123",
            "iat": ts - 10,
            "exp": ts + 1800,
        }
        if phone:
            payload["phone_number"] = phone
        if email:
            payload["email"] = email
            payload["email_verified"] = verified
        return jwt.encode(payload, private_key, algorithm="RS256", headers={"kid": "test-kid"})

    reg_payload = {
        "role": "job_seeker",
        "name": "Firebase User",
        "email": "firebase.user@gmail.com",
        "phone": "+919123456789",
        "password": "Firebase@2026",
        "college": "BMS College of Engineering",
        "degree": "B.E. Computer Science",
    }
    otp_req = client.post("/api/auth/register/otp", json=reg_payload)
    assert otp_req.status_code == 200, otp_req.text
    otp_body = otp_req.json()
    assert otp_body["verification_mode"] == "email_only"
    assert otp_body["firebase_phone"] is False
    assert otp_body["email_via_firebase"] is True

    wrong_email_tok = make_fb_token(email="other.person@gmail.com", verified=True)
    email_tok = make_fb_token(email="firebase.user@gmail.com", verified=True)
    bad_reg = client.post(
        "/api/auth/register",
        json={**reg_payload, "firebase_email_id_token": wrong_email_tok},
    )
    assert bad_reg.status_code == 400

    good_reg = client.post(
        "/api/auth/register",
        json={**reg_payload, "firebase_email_id_token": email_tok},
    )
    assert good_reg.status_code == 201, good_reg.text
    assert good_reg.json()["user"]["email"] == "firebase.user@gmail.com"

    # Login via single Email OTP + Firebase Google token
    login_req = client.post("/api/auth/otp/request", json={"identifier": "+919123456789"})
    assert login_req.status_code == 200, login_req.text
    assert login_req.json()["verification_mode"] == "email_only"

    login_verify = client.post(
        "/api/auth/otp/verify",
        json={
            "identifier": "+919123456789",
            "firebase_email_id_token": email_tok,
        },
    )
    assert login_verify.status_code == 200, login_verify.text
    assert "access_token" in login_verify.json()

    # Forgot password via Firebase email token
    fp_req = client.post("/api/auth/forgot-password/otp", json={"identifier": "firebase.user@gmail.com"})
    assert fp_req.status_code == 200, fp_req.text
    assert fp_req.json()["verification_mode"] == "email_only"

    fp_reset = client.post(
        "/api/auth/forgot-password/reset",
        json={
            "identifier": "firebase.user@gmail.com",
            "firebase_email_id_token": email_tok,
            "new_password": "FirebaseNew@2026",
        },
    )
    assert fp_reset.status_code == 200, fp_reset.text
    assert fp_reset.json()["reset"] is True


def test_permanent_account_deletion_24h_recovery_and_re_registration(client: TestClient, monkeypatch):
    from datetime import datetime, timedelta, timezone
    from sqlalchemy import select
    from app.database import SessionLocal
    from app.models import SecurityAuditLog, SeekerProfile, User

    monkeypatch.setattr(settings, "smtp_user", "")
    monkeypatch.setattr(settings, "smtp_password", "")
    monkeypatch.setattr(settings, "resend_api_key", "")
    monkeypatch.setattr(settings, "twilio_account_sid", "")
    monkeypatch.setattr(settings, "fast2sms_api_key", "")
    monkeypatch.setattr(settings, "sms_webhook_url", "")
    monkeypatch.setattr(settings, "firebase_api_key", "")
    monkeypatch.setattr(settings, "firebase_project_id", "")
    monkeypatch.setattr(settings, "otp_resend_seconds", 0)

    email = "delete.lifecycle@gmail.com"
    phone = "+919800001234"
    password = "DeleteMe@2026"
    reg = _register_gmail(client, email, password=password, phone=phone)
    assert reg.status_code == 201, reg.text
    token = reg.json()["access_token"]
    old_user_id = reg.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Schedule permanent deletion (requires password + delete_account OTP + confirmation="DELETE")
    otp_res = client.post(
        "/api/settings/security-otp",
        headers=headers,
        json={"purpose": "delete_account", "current_password": password},
    )
    assert otp_res.status_code == 200, otp_res.text
    otp_code = otp_res.json()["dev_code"]

    bad_confirm = client.post(
        "/api/settings/account/delete",
        headers=headers,
        json={"current_password": password, "otp_code": otp_code, "confirmation": "REMOVE"},
    )
    assert bad_confirm.status_code == 422

    scheduled = client.post(
        "/api/settings/account/delete",
        headers=headers,
        json={"current_password": password, "otp_code": otp_code, "confirmation": "DELETE"},
    )
    assert scheduled.status_code == 200, scheduled.text
    assert scheduled.json()["scheduled"] is True
    assert scheduled.json()["grace_hours"] == 24

    # Active session is immediately revoked
    assert client.get("/api/auth/me", headers=headers).status_code == 401

    # Login within 24h alerts recovery window; duplicate registration is blocked until 24h expires
    blocked_login = client.post("/api/auth/login", json={"email": email, "password": password})
    assert blocked_login.status_code == 403
    assert "recover" in blocked_login.json()["detail"].lower()

    blocked_rereg = client.post(
        "/api/auth/register/otp",
        json={"role": "job_seeker", "name": "Retry", "email": email, "phone": phone, "password": password},
    )
    assert blocked_rereg.status_code == 409

    # 2. Recover within 24 hours restores full access cleanly
    recovered = client.post("/api/auth/account/recover", json={"identifier": email, "password": password})
    assert recovered.status_code == 200, recovered.text
    assert recovered.json()["recovered"] is True
    recovered_headers = {"Authorization": f"Bearer {recovered.json()['access_token']}"}
    assert client.get("/api/auth/me", headers=recovered_headers).status_code == 200

    # 3. Schedule deletion again, then simulate 24 hours passing -> auto-purged & re-registration allowed
    otp_res2 = client.post(
        "/api/settings/security-otp",
        headers=recovered_headers,
        json={"purpose": "delete_account", "current_password": password},
    )
    assert otp_res2.status_code == 200
    sched2 = client.post(
        "/api/settings/account/delete",
        headers=recovered_headers,
        json={"current_password": password, "otp_code": otp_res2.json()["dev_code"], "confirmation": "DELETE"},
    )
    assert sched2.status_code == 200

    with SessionLocal() as db:
        row = db.get(User, old_user_id)
        assert row is not None
        row.scheduled_delete_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()

    # Step 3a: triggering register OTP auto-purges expired deleted account first
    fresh_reg = _register_gmail(client, email, password="BrandNew@2026", phone=phone)
    assert fresh_reg.status_code == 201, fresh_reg.text
    new_user_id = fresh_reg.json()["user"]["id"]

    # Old password no longer works; new password works cleanly; old audit logs were completely purged
    assert client.post("/api/auth/login", json={"email": email, "password": password}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": "BrandNew@2026"}).status_code == 200
    with SessionLocal() as db:
        logs = list(db.scalars(select(SecurityAuditLog).where(SecurityAuditLog.user_id == new_user_id)).all())
        assert all(log.event_type != "account_deletion_scheduled" for log in logs)
        assert db.get(User, new_user_id) is not None


def test_simple_certificate_post_upload_without_optional_fields(client: TestClient, monkeypatch):
    monkeypatch.setattr(settings, "smtp_user", "")
    monkeypatch.setattr(settings, "smtp_password", "")
    monkeypatch.setattr(settings, "firebase_api_key", "")
    monkeypatch.setattr(settings, "firebase_project_id", "")

    reg = _register_gmail(client, "simple.post@gmail.com", password="SimplePost@2026", phone="+919811112233")
    assert reg.status_code == 201, reg.text
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    upload_res = client.post(
        "/api/certifications",
        headers=headers,
        data={"title": "Python & SQL Basics Certificate"},
        files={"file": ("cert.png", b"\x89PNG\r\n\x1a\nsample-image-bytes", "image/png")},
    )
    assert upload_res.status_code == 201, upload_res.text
    cert = upload_res.json()["certificate"]
    assert cert["title"] == "Python & SQL Basics Certificate"
    assert cert["issuer"] == "Uploaded Certificate"
    assert "Python" in cert["mapped_skills"]
    assert cert["file_url"].startswith("/uploads/certificates/")


def test_community_feed_profile_post_counts_and_five_star_ratings(client: TestClient, monkeypatch):
    monkeypatch.setattr(settings, "smtp_user", "")
    monkeypatch.setattr(settings, "smtp_password", "")
    monkeypatch.setattr(settings, "firebase_api_key", "")
    monkeypatch.setattr(settings, "firebase_project_id", "")

    alice_reg = _register_gmail(client, "alice.feed@gmail.com", password="AliceFeed@2026", phone="+919822220001")
    assert alice_reg.status_code == 201, alice_reg.text
    alice_id = alice_reg.json()["user"]["id"]
    alice_headers = {"Authorization": f"Bearer {alice_reg.json()['access_token']}"}

    bob_reg = _register_gmail(client, "bob.viewer@gmail.com", password="BobViewer@2026", phone="+919822220002")
    assert bob_reg.status_code == 201, bob_reg.text
    bob_headers = {"Authorization": f"Bearer {bob_reg.json()['access_token']}"}

    # Alice posts a certificate and a showcase video reel
    cert_res = client.post(
        "/api/certifications",
        headers=alice_headers,
        data={"title": "Kubernetes Deployment Post"},
        files={"file": ("k8s.png", b"\x89PNG\r\n\x1a\ncert-bytes", "image/png")},
    )
    assert cert_res.status_code == 201, cert_res.text

    reel_res = client.post(
        "/api/certifications/showcase",
        headers=alice_headers,
        data={"title": "Kubernetes Demo Video Reel", "skill_tags": "Kubernetes"},
        files={"file": ("demo.mp4", b"fake-mp4-video-bytes", "video/mp4")},
    )
    assert reel_res.status_code == 201, reel_res.text

    # Bob sees Alice's certificate post and video reel in /api/reels community_items
    feed = client.get("/api/reels", headers=bob_headers)
    assert feed.status_code == 200, feed.text
    community = feed.json()["community_items"]
    alice_items = [item for item in community if item["author_id"] == alice_id]
    assert {item["kind"] for item in alice_items} >= {"certificate", "showcase"}
    assert alice_items[0]["author"]["posts_count"] == 2

    # Self-rating and invalid stars are rejected
    assert client.post(f"/api/social/profiles/{alice_id}/rate", headers=alice_headers, json={"stars": 5}).status_code == 400
    assert client.post(f"/api/social/profiles/{alice_id}/rate", headers=bob_headers, json={"stars": 6}).status_code == 422

    # Bob rates Alice 4 stars, then updates to 5 stars
    r1 = client.post(f"/api/social/profiles/{alice_id}/rate", headers=bob_headers, json={"stars": 4})
    assert r1.status_code == 200, r1.text
    assert r1.json()["rating_avg"] == 4.0
    assert r1.json()["rating_count"] == 1
    assert r1.json()["my_rating"] == 4

    r2 = client.post(f"/api/social/profiles/{alice_id}/rate", headers=bob_headers, json={"stars": 5})
    assert r2.status_code == 200, r2.text
    assert r2.json()["rating_avg"] == 5.0
    assert r2.json()["rating_count"] == 1
    assert r2.json()["my_rating"] == 5

    # Alice's public profile and /auth/me both reflect posts_count == 2 and 5.0 rating
    pub = client.get(f"/api/social/profiles/{alice_id}", headers=bob_headers)
    assert pub.status_code == 200, pub.text
    pub_json = pub.json()
    assert pub_json["posts_count"] == 2
    assert pub_json["rating_avg"] == 5.0
    assert pub_json["rating_count"] == 1
    assert pub_json["my_rating"] == 5
    assert len(pub_json["certificates"]) == 1
    assert len(pub_json["showcase"]) == 1

    me = client.get("/api/auth/me", headers=alice_headers).json()
    assert me["posts_count"] == 2
    assert me["rating_avg"] == 5.0
    assert me["rating_count"] == 1


def test_certificate_verify_with_qr_or_link_without_credential_id(client, monkeypatch):
    monkeypatch.setattr(settings, "firebase_api_key", "")
    monkeypatch.setattr(settings, "firebase_project_id", "")

    reg = _register_gmail(client, "qr.cert@gmail.com", password="QrCert@2026", phone="+919822220010")
    assert reg.status_code == 201, reg.text
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # 1. Auto-verify via QR verification link during upload without needing credential_id
    auto_res = client.post(
        "/api/certifications",
        headers=headers,
        data={
            "title": "Infosys Springboard Cyber Security",
            "qr_payload": "https://verify.onwingspan.com/cert/abc123",
            "auto_verify": "true",
        },
        files={"file": ("infosys.png", b"\x89PNG\r\n\x1a\ncert-bytes", "image/png")},
    )
    assert auto_res.status_code == 201, auto_res.text
    auto_cert = auto_res.json()["certificate"]
    assert auto_cert["verified_status"] == "verified"
    assert auto_cert["verification_url"] == "https://verify.onwingspan.com/cert/abc123"

    # 2. Pending upload without credential_id can later pass /verify via QR scan payload
    pending_res = client.post(
        "/api/certifications",
        headers=headers,
        data={"title": "Workshop Attendance Certificate"},
        files={"file": ("workshop.png", b"\x89PNG\r\n\x1a\nimg", "image/png")},
    )
    assert pending_res.status_code == 201, pending_res.text
    pending_id = pending_res.json()["certificate"]["id"]
    assert pending_res.json()["certificate"]["verified_status"] == "pending_review"

    verify_res = client.post(
        f"/api/certifications/{pending_id}/verify",
        headers=headers,
        json={"qr_payload": "https://coursera.org/verify/XYZ987", "qr_verified": True},
    )
    assert verify_res.status_code == 200, verify_res.text
    assert verify_res.json()["certificate"]["verified_status"] == "verified"
    assert verify_res.json()["certificate"]["verification_url"] == "https://coursera.org/verify/XYZ987"


def test_large_avatar_and_cover_image_uploads(client: TestClient):
    reg = _register_gmail(client, "bigimg.user@gmail.com", password="BigImg@2026", phone="+919822220011")
    assert reg.status_code == 201, reg.text
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # Previously rejected > 2 MB avatar and > 5 MB cover; now accepted cleanly up to 25 MB.
    big_avatar = b"\x89PNG\r\n\x1a\n" + (b"A" * (3 * 1024 * 1024))
    avatar_res = client.post(
        "/api/profile/avatar",
        headers=headers,
        files={"file": ("avatar-3mb.png", big_avatar, "image/png")},
    )
    assert avatar_res.status_code == 200, avatar_res.text
    assert avatar_res.json()["user"]["avatar_url"]

    big_cover = b"\xff\xd8\xff\xe0" + (b"C" * (6 * 1024 * 1024))
    cover_res = client.post(
        "/api/profile/cover",
        headers=headers,
        files={"file": ("cover-6mb.jpg", big_cover, "image/jpeg")},
    )
    assert cover_res.status_code == 200, cover_res.text
    assert cover_res.json()["user"]["cover_url"]


def test_vercel_ephemeral_session_cross_container_persistence(client: TestClient, monkeypatch):
    import app.deps as deps
    from app.database import SessionLocal
    from app.models import AuthSession, SeekerProfile, User
    from app.security import create_access_token

    monkeypatch.setattr(deps, "IS_VERCEL", True)
    token, _, _ = create_access_token(
        user_id=9876,
        role="job_seeker",
        token_version=1,
        email="cold.container@gmail.com",
        name="Cold Container User",
    )
    headers = {"Authorization": f"Bearer {token}"}

    # Simulates landing on a fresh Vercel /tmp container that never saw the login/register request.
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200, me.text
    assert me.json()["email"] == "cold.container@gmail.com"
    assert me.json()["name"] == "Cold Container User"

    # Explicit local logout still revokes that session token if recorded in the container DB.
    from datetime import timedelta

    with SessionLocal() as db:
        user = db.get(User, me.json()["id"])
        assert user is not None
        assert db.get(SeekerProfile, user.id) is not None
        payload = deps.decode_access_token(token)
        db.add(
            AuthSession(
                jti=payload["jti"],
                user_id=user.id,
                expires_at=deps.as_utc(user.created_at) + timedelta(minutes=30),
            )
        )
        db.commit()
    out = client.post("/api/auth/logout", headers=headers)
    assert out.status_code == 200
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_multi_login_rate_limiter_isolation_and_cross_worker_otp(client: TestClient):
    from concurrent.futures import ThreadPoolExecutor

    from app.database import init_db
    from app.security import otp_store

    # Repeated/parallel init_db calls remain idempotent under concurrent cold starts.
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(init_db, True) for _ in range(4)]
        for fut in futures:
            fut.result()

    # Cross-worker OTP verification: issue OTP (simulating worker 1), wipe worker RAM, verify via otp_token (worker 2).
    user_email = "worker.pool@gmail.com"
    reg = _register_gmail(client, user_email, password="WorkerPass@2026", phone="+91 98111 22334")
    assert reg.status_code == 201, reg.text

    otp_req = client.post("/api/auth/otp/request", json={"identifier": user_email})
    assert otp_req.status_code == 200, otp_req.text
    otp_body = otp_req.json()
    otp_store._codes.clear()
    otp_verify = client.post(
        "/api/auth/otp/verify",
        json={
            "identifier": user_email,
            "email_code": otp_body["dev_email_code"],
            "otp_token": otp_body["otp_token"],
        },
    )
    assert otp_verify.status_code == 200, otp_verify.text
    token_a = otp_verify.json()["access_token"]

    # Second simultaneous user sharing the same client IP gets an isolated authenticated rate-limit bucket.
    reg_b = _register_gmail(client, "worker.peer@gmail.com", password="WorkerPass@2026", phone="+91 98111 22335")
    assert reg_b.status_code == 201, reg_b.text
    token_b = reg_b.json()["access_token"]

    rate_limiter.reset()
    headers_a = {"Authorization": f"Bearer {token_a}"}
    headers_b = {"Authorization": f"Bearer {token_b}"}
    for _ in range(rate_limiter.sensitive_limit):
        assert client.get("/api/auth/me", headers=headers_a).status_code == 200
    assert client.get("/api/auth/me", headers=headers_a).status_code == 429
    # Peer user behind the same shared campus/office IP still authenticates without 429.
    assert client.get("/api/auth/me", headers=headers_b).status_code == 200
    rate_limiter.reset()


