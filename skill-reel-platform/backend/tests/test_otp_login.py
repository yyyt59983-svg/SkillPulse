import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

TMP_DIR = Path(tempfile.mkdtemp(prefix="skillpulse-otp-test-"))
os.environ.setdefault("DATABASE_URL", f"sqlite:///{(TMP_DIR / 'test_otp.db').as_posix()}")
os.environ.setdefault("UPLOAD_DIR", str(TMP_DIR / "uploads"))
os.environ.setdefault("EMBEDDING_API_URL", "")

from sqlalchemy import inspect  # noqa: E402

from app.config import settings  # noqa: E402
from app.database import engine  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import seed  # noqa: E402
from app.services import notify  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        seed(reset=True)
        yield test_client


@pytest.fixture(autouse=True)
def clean_provider_settings(monkeypatch):
    monkeypatch.setattr(settings, "smtp_user", "")
    monkeypatch.setattr(settings, "smtp_password", "")
    monkeypatch.setattr(settings, "resend_api_key", "")
    monkeypatch.setattr(settings, "twilio_account_sid", "")
    monkeypatch.setattr(settings, "twilio_auth_token", "")
    monkeypatch.setattr(settings, "twilio_from", "")
    monkeypatch.setattr(settings, "fast2sms_api_key", "")
    monkeypatch.setattr(settings, "sms_webhook_url", "")
    monkeypatch.setattr(settings, "firebase_api_key", "")
    monkeypatch.setattr(settings, "firebase_project_id", "")
    monkeypatch.setattr(settings, "otp_dev_mode", True)
    monkeypatch.setattr(settings, "otp_resend_seconds", 30)


def test_otp_login_with_email_and_mobile(client: TestClient):
    by_email = client.post("/api/auth/otp/request", json={"identifier": "aarav@skillpulse.dev"})
    assert by_email.status_code == 200, by_email.text
    body = by_email.json()
    assert body["sent"] is True
    assert body["dual_channel"] is True
    assert body["channels"] == {"email": False, "sms": False}
    assert len(body["dev_email_code"]) == 6
    assert len(body["dev_phone_code"]) == 6
    assert body["dev_email_code"] != body["dev_phone_code"]
    assert body["masked_email"].endswith("@skillpulse.dev")
    assert body["masked_phone"].endswith("3210")
    # One-time codes are never written to the database.
    assert "otp_codes" not in inspect(engine).get_table_names()

    # Wrong phone code is rejected even with valid email code.
    wrong = client.post(
        "/api/auth/otp/verify",
        json={
            "identifier": "aarav@skillpulse.dev",
            "email_code": body["dev_email_code"],
            "phone_code": "000000" if body["dev_phone_code"] != "000000" else "111111",
        },
    )
    assert wrong.status_code == 400

    verified = client.post(
        "/api/auth/otp/verify",
        json={
            "identifier": "aarav@skillpulse.dev",
            "email_code": body["dev_email_code"],
            "phone_code": body["dev_phone_code"],
        },
    )
    assert verified.status_code == 200, verified.text
    token = verified.json()["access_token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "aarav@skillpulse.dev"

    # The same codes cannot be reused.
    reused = client.post(
        "/api/auth/otp/verify",
        json={
            "identifier": "aarav@skillpulse.dev",
            "email_code": body["dev_email_code"],
            "phone_code": body["dev_phone_code"],
        },
    )
    assert reused.status_code == 400

    # Sign in with a mobile number in local format (no country code).
    by_phone = client.post("/api/auth/otp/request", json={"identifier": "9876543210"})
    assert by_phone.status_code == 200, by_phone.text
    phone_body = by_phone.json()
    verified_phone = client.post(
        "/api/auth/otp/verify",
        json={
            "identifier": "9876543210",
            "email_code": phone_body["dev_email_code"],
            "phone_code": phone_body["dev_phone_code"],
        },
    )
    assert verified_phone.status_code == 200, verified_phone.text
    assert verified_phone.json()["user"]["id"] == 3


def test_otp_resend_is_throttled_and_unknown_account_fails(client: TestClient):
    unknown = client.post("/api/auth/otp/request", json={"identifier": "nobody@example.com"})
    assert unknown.status_code == 404

    first = client.post("/api/auth/otp/request", json={"identifier": "recruiter@technova.dev"})
    assert first.status_code == 200, first.text
    second = client.post("/api/auth/otp/request", json={"identifier": "recruiter@technova.dev"})
    assert second.status_code == 429


def test_otp_sends_real_email_and_sms_when_providers_are_configured(client: TestClient, monkeypatch):
    calls = {"email": [], "sms": []}

    async def fake_resend(to_email, subject, html, text):
        calls["email"].append({"to": to_email, "subject": subject, "code_in_text": text})
        return None

    async def fake_twilio(to_phone, body):
        calls["sms"].append({"to": to_phone, "body": body})
        return None

    monkeypatch.setattr(notify, "_send_resend", fake_resend)
    monkeypatch.setattr(notify, "_send_twilio", fake_twilio)
    monkeypatch.setattr(settings, "resend_api_key", "re_test_key")
    monkeypatch.setattr(settings, "twilio_account_sid", "ACtest")
    monkeypatch.setattr(settings, "twilio_auth_token", "test_token")
    monkeypatch.setattr(settings, "twilio_from", "+15005550006")
    monkeypatch.setattr(settings, "otp_resend_seconds", 0)

    response = client.post("/api/auth/otp/request", json={"identifier": "talent@cloudforge.dev"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["channels"] == {"email": True, "sms": True}
    assert body["dev_email_code"] is None
    assert body["dev_phone_code"] is None
    assert body["providers_configured"] == {"email": True, "sms": True}
    assert body["delivery_errors"] == []
    assert calls["email"][0]["to"] == "talent@cloudforge.dev"
    assert calls["sms"][0]["to"] == "+918040001200"
    assert "SkillPulse" in calls["sms"][0]["body"]

    # Both codes sent over email and SMS are required to sign in.
    email_code = calls["email"][0]["code_in_text"].split(" is ")[1].split(".")[0]
    phone_code = calls["sms"][0]["body"].split(" is ")[1].split(".")[0]
    verified = client.post(
        "/api/auth/otp/verify",
        json={"identifier": "talent@cloudforge.dev", "email_code": email_code, "phone_code": phone_code},
    )
    assert verified.status_code == 200, verified.text


def test_phone_normalization_and_masking():
    assert notify.normalize_phone("98765 43210") == "+919876543210"
    assert notify.normalize_phone("+91 98765-43210") == "+919876543210"
    assert notify.normalize_phone("080 4000 1200") == "+918040001200"
    assert notify.mask_email("aarav@skillpulse.dev") == "aa***@skillpulse.dev"
    assert notify.mask_phone("+919876543210") == "+91 ***** 3210"
