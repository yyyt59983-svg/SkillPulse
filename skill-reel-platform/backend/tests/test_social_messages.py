import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

TMP_DIR = Path(tempfile.mkdtemp(prefix="skillpulse-social-test-"))
os.environ.setdefault("DATABASE_URL", f"sqlite:///{(TMP_DIR / 'test_social.db').as_posix()}")
os.environ.setdefault("UPLOAD_DIR", str(TMP_DIR / "uploads"))
os.environ.setdefault("EMBEDDING_API_URL", "")

from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402
from tests.fixtures import seed_test_fixtures  # noqa: E402


@pytest.fixture(scope="module")
def client():
    prev = settings.otp_dev_mode
    settings.otp_dev_mode = True
    try:
        with TestClient(app) as test_client:
            seed_test_fixtures(reset=True)
            yield test_client
    finally:
        settings.otp_dev_mode = prev


def login_token(client: TestClient, email: str, password: str = "demo1234") -> str:
    response = client.post("/api/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def test_directory_lists_people_for_seekers_and_follow_toggles(client: TestClient):
    seeker = auth(login_token(client, "aarav@skillpulse.dev"))
    provider = auth(login_token(client, "recruiter@technova.dev"))

    directory = client.get("/api/directory", headers=seeker)
    assert directory.status_code == 200, directory.text
    people = directory.json()["profiles"]
    assert {person["id"] for person in people} == {1, 2, 4}
    assert all(person["is_self"] is False for person in people)

    # 1. Sending follow sends a pending follow request (followers_count remains 0 until accepted).
    req = client.post("/api/social/follow/1", headers=seeker)
    assert req.status_code == 200, req.text
    assert req.json()["following"] is False
    assert req.json()["follow_status"] == "pending"
    assert req.json()["requested"] is True
    assert req.json()["followers_count"] == 0

    # Target user sees the incoming follow request and accepts it.
    incoming = client.get("/api/social/follow-requests", headers=provider)
    assert incoming.status_code == 200, incoming.text
    assert incoming.json()["incoming_count"] == 1
    request_id = incoming.json()["incoming"][0]["id"]
    accepted = client.post(f"/api/social/follow-requests/{request_id}/accept", headers=provider)
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["follow_status"] == "accepted"
    assert accepted.json()["followers_count"] == 1

    # 2. One-way follow cannot view target's followers/following list until mutual follow!
    locked = client.get("/api/social/profiles/1/connections?kind=followers", headers=seeker)
    assert locked.status_code == 200
    assert locked.json()["allowed"] is False
    assert locked.json()["reason"] == "mutual_follow_required"

    # Reverse follow request + accept unlocks mutual connections and public performance/strength stats.
    rev_req = client.post("/api/social/follow/3", headers=provider)
    assert rev_req.json()["follow_status"] == "pending"
    seeker_reqs = client.get("/api/social/follow-requests", headers=seeker).json()
    assert seeker_reqs["incoming_count"] == 1
    client.post(f"/api/social/follow-requests/{seeker_reqs['incoming'][0]['id']}/accept", headers=seeker)

    unlocked = client.get("/api/social/profiles/1/connections?kind=followers", headers=seeker)
    assert unlocked.status_code == 200
    assert unlocked.json()["allowed"] is True
    assert len(unlocked.json()["items"]) == 1

    # Unfollow removes the accepted follow edge cleanly.
    again = client.post("/api/social/follow/1", headers=seeker)
    assert again.json()["following"] is False
    assert again.json()["follow_status"] == "none"
    assert again.json()["followers_count"] == 0

    self_follow = client.post("/api/social/follow/3", headers=seeker)
    assert self_follow.status_code == 400

    profile = client.get("/api/social/profiles/1", headers=seeker)
    assert profile.status_code == 200
    body = profile.json()
    assert body["company_name"] == "TechNova Labs"
    assert "performance" in body
    assert "email" not in body and "phone" not in body

    seeker_card = client.get("/api/social/profiles/3", headers=provider)
    assert seeker_card.status_code == 200
    assert "profile_strength" in seeker_card.json()
    assert isinstance(seeker_card.json()["profile_strength"]["checklist"], list)


def test_messages_attachments_unread_and_realtime(client: TestClient):
    seeker_token = login_token(client, "aarav@skillpulse.dev")
    provider_token = login_token(client, "recruiter@technova.dev")
    seeker = auth(seeker_token)
    provider = auth(provider_token)

    opened = client.post("/api/messages/conversations", headers=seeker, json={"user_id": 1})
    assert opened.status_code == 201, opened.text
    conversation_id = opened.json()["id"]
    assert opened.json()["peer"]["company_name"] == "TechNova Labs"

    with client.websocket_connect(f"/api/ws?token={seeker_token}") as websocket:
        assert websocket.receive_json()["type"] == "connected"

        text_message = client.post(
            f"/api/messages/conversations/{conversation_id}/messages",
            headers=provider,
            data={"body": "Hello from TechNova"},
        )
        assert text_message.status_code == 201, text_message.text
        event = websocket.receive_json()
        assert event["type"] == "message.new"
        assert event["message"]["body"] == "Hello from TechNova"

        upload = client.post(
            f"/api/messages/conversations/{conversation_id}/messages",
            headers=provider,
            data={"body": "Job description attached https://example.com/role"},
            files={"file": ("role.pdf", b"%PDF-1.4 sample", "application/pdf")},
        )
        assert upload.status_code == 201, upload.text
        attachment = upload.json()
        assert attachment["attachment_type"] == "pdf"
        assert attachment["attachment_url"].startswith("/uploads/messages/")
        assert websocket.receive_json()["type"] == "message.new"

    unread = client.get("/api/messages/unread-count", headers=seeker)
    assert unread.json()["unread"] == 2
    conversations = client.get("/api/messages/conversations", headers=seeker).json()
    assert conversations["items"][0]["unread_count"] == 2

    thread = client.get(f"/api/messages/conversations/{conversation_id}/messages", headers=seeker)
    assert thread.status_code == 200
    assert len(thread.json()["items"]) == 2
    assert "email" not in (thread.json()["conversation"]["peer"] or {})
    assert client.get("/api/messages/unread-count", headers=seeker).json()["unread"] == 0

    # Image attachment is accepted too.
    image = client.post(
        f"/api/messages/conversations/{conversation_id}/messages",
        headers=seeker,
        data={"body": ""},
        files={"file": ("photo.png", b"\x89PNG\r\n\x1a\nfake", "image/png")},
    )
    assert image.status_code == 201
    assert image.json()["attachment_type"] == "image"

    empty = client.post(f"/api/messages/conversations/{conversation_id}/messages", headers=seeker, data={"body": "  "})
    assert empty.status_code == 422
    self_chat = client.post("/api/messages/conversations", headers=seeker, json={"user_id": 3})
    assert self_chat.status_code == 400


def test_settings_theme_password_and_account(client: TestClient):
    token = login_token(client, "talent@cloudforge.dev")
    headers = auth(token)

    settings = client.get("/api/settings", headers=headers)
    assert settings.status_code == 200
    assert settings.json()["theme"] == "system"

    updated = client.patch("/api/settings", headers=headers, json={"theme": "dark", "profile_visible": False})
    assert updated.json()["theme"] == "dark"
    assert updated.json()["profile_visible"] is False

    # Hidden profiles drop out of the directory people list for other members.
    seeker = auth(login_token(client, "aarav@skillpulse.dev"))
    people = client.get("/api/directory", headers=seeker).json()["profiles"]
    assert 2 not in {person["id"] for person in people}
    client.patch("/api/settings", headers=headers, json={"profile_visible": True})

    pw_otp = client.post(
        "/api/settings/security-otp",
        headers=headers,
        json={"purpose": "password_change", "current_password": "demo1234"},
    )
    assert pw_otp.status_code == 200, pw_otp.text
    pw_code = pw_otp.json()["dev_code"]

    wrong = client.post(
        "/api/settings/password",
        headers=headers,
        json={"current_password": "wrong", "new_password": "NewPass@123", "otp_code": pw_code},
    )
    assert wrong.status_code == 400
    changed = client.post(
        "/api/settings/password",
        headers=headers,
        json={"current_password": "demo1234", "new_password": "NewPass@123", "otp_code": pw_code},
    )
    assert changed.status_code == 200, changed.text
    headers = auth(changed.json()["access_token"])
    login_token(client, "talent@cloudforge.dev", "NewPass@123")

    restore_otp = client.post(
        "/api/settings/security-otp",
        headers=headers,
        json={"purpose": "password_change", "current_password": "NewPass@123"},
    )
    assert restore_otp.status_code == 200, restore_otp.text
    restored = client.post(
        "/api/settings/password",
        headers=headers,
        json={"current_password": "NewPass@123", "new_password": "DemoPass@123", "otp_code": restore_otp.json()["dev_code"]},
    )
    assert restored.status_code == 200, restored.text
    headers = auth(restored.json()["access_token"])

    acct_otp = client.post(
        "/api/settings/security-otp",
        headers=headers,
        json={"purpose": "account_change", "current_password": "DemoPass@123", "target_email": "arjun.cloudforge@gmail.com"},
    )
    assert acct_otp.status_code == 200, acct_otp.text
    account = client.patch(
        "/api/settings/account",
        headers=headers,
        json={
            "name": "Arjun Rao",
            "email": "arjun.cloudforge@gmail.com",
            "phone": "+91 99999 00000",
            "current_password": "DemoPass@123",
            "otp_code": acct_otp.json()["dev_code"],
        },
    )
    assert account.status_code == 200, account.text
    assert account.json()["user"]["phone"] == "+91 99999 00000"
    assert account.json()["user"]["email"] == "arjun.cloudforge@gmail.com"
    headers = auth(account.json()["access_token"])

    non_gmail = client.post(
        "/api/settings/security-otp",
        headers=headers,
        json={"purpose": "account_change", "current_password": "DemoPass@123", "target_email": "other@example.com"},
    )
    assert non_gmail.status_code == 422
