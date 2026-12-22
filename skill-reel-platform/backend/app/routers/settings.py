from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import get_current_user
from ..models import AuthSession, SecurityAuditLog, User, UserSetting
from ..schemas import (
    AccountUpdateRequest,
    DeleteAccountRequest,
    PasswordChangeRequest,
    SecurityOtpRequest,
    SettingsUpdateRequest,
    TotpActionRequest,
    TotpSetupRequest,
)
from ..security import (
    as_utc,
    email_in_use,
    generate_totp_secret,
    hash_password,
    is_gmail,
    issue_session_token,
    otp_store,
    phone_in_use,
    record_security_event,
    revoke_user_sessions,
    totp_uri,
    validate_gmail,
    validate_strong_password,
    verify_password,
    verify_totp,
)
from ..serializers import iso, user_out
from ..services.account_lifecycle import DELETE_GRACE_HOURS, deletion_deadline
from ..services.notify import (
    _send_email,
    deliver_otp,
    email_configured,
    log_terminal_otps,
    mask_email,
    mask_phone,
    normalize_phone,
    sms_configured,
)

router = APIRouter(prefix="/api/settings", tags=["Account Settings"])


def _settings_row(db: Session, user_id: int) -> UserSetting:
    row = db.get(UserSetting, user_id)
    if row is not None:
        return row
    try:
        row = UserSetting(user_id=user_id)
        db.add(row)
        db.commit()
        db.refresh(row)
        return row
    except IntegrityError:
        db.rollback()
        existing = db.get(UserSetting, user_id)
        if existing is not None:
            return existing
        raise


def _settings_out(row: UserSetting) -> dict:
    return {
        "theme": row.theme if row.theme in ("light", "dark", "system") else "system",
        "email_notifications": row.email_notifications,
        "message_notifications": row.message_notifications,
        "message_sounds": row.message_sounds,
        "profile_visible": row.profile_visible,
    }


@router.get("")
def get_settings(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _settings_out(_settings_row(db, current_user.id))


@router.patch("")
def update_settings(
    payload: SettingsUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = _settings_row(db, current_user.id)
    data = payload.model_dump(exclude_unset=True)
    if "theme" in data and data["theme"] is not None:
        if data["theme"] not in ("light", "dark", "system"):
            raise HTTPException(status_code=422, detail="Theme must be light, dark or system.")
        row.theme = data["theme"]
    for field in ("email_notifications", "message_notifications", "message_sounds", "profile_visible"):
        if field in data and data[field] is not None:
            setattr(row, field, bool(data[field]))
    db.commit()
    db.refresh(row)
    return _settings_out(row)


@router.post("/security-otp")
async def request_security_otp(
    payload: SecurityOtpRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Layer 2 gate: verify current password and send a one-time code for password or account changes."""
    if not verify_password(payload.current_password, current_user.password_hash):
        record_security_event(db, current_user.id, "security_otp_denied", f"Wrong current password for {payload.purpose}", request)
        db.commit()
        raise HTTPException(status_code=400, detail="Current password is not correct.")

    destination_email = current_user.email
    metadata: dict = {}
    if payload.purpose == "account_change" and payload.target_email is not None:
        target = validate_gmail(str(payload.target_email))
        if target != current_user.email.lower() and email_in_use(db, target, current_user.id):
            raise HTTPException(status_code=409, detail="Another account already uses this Gmail.")
        destination_email = target
        metadata["target_email"] = target
    elif payload.purpose == "account_change" and not is_gmail(current_user.email):
        raise HTTPException(
            status_code=422,
            detail="Only Gmail accounts (@gmail.com) are allowed for account changes. Enter a @gmail.com email.",
        )

    code = otp_store.issue(current_user.id, payload.purpose, metadata=metadata)
    phone = normalize_phone(current_user.phone) if current_user.phone.strip() else ""
    sms_target = phone if sms_configured() or not email_configured() else ""
    delivery = await deliver_otp(destination_email, sms_target, code, settings.otp_expire_minutes)
    delivered = delivery["email"] or delivery["sms"]
    dev_code = code if settings.otp_dev_mode and not delivered else None
    if not delivered and dev_code is None:
        if settings.otp_require_external:
            otp_store.discard(current_user.id, payload.purpose)
            reason = " ".join(delivery["errors"]) if delivery["errors"] else "Email and SMS providers are not configured."
            raise HTTPException(
                status_code=502,
                detail=f"Real-time OTP delivery failed: {reason}",
            )
        log_terminal_otps(payload.purpose, destination_email, code, delivery["email"], phone, code, delivery["sms"])
    record_security_event(db, current_user.id, "security_otp_requested", f"Issued code for {payload.purpose}", request)
    db.commit()
    return {
        "sent": True,
        "purpose": payload.purpose,
        "channels": {"email": delivery["email"], "sms": delivery["sms"]},
        "terminal_fallback": not delivered and dev_code is None,
        "masked_email": mask_email(destination_email),
        "masked_phone": mask_phone(phone) if phone else "",
        "expires_in": settings.otp_expire_minutes * 60,
        "resend_after": settings.otp_resend_seconds,
        "dev_code": dev_code,
        "providers_configured": {"email": email_configured(), "sms": sms_configured()},
        "delivery_errors": delivery["errors"],
    }


@router.post("/password")
def change_password(
    payload: PasswordChangeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is not correct.")
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=400, detail="New password must be different from the current password.")
    validate_strong_password(payload.new_password, current_user.email)
    otp_store.verify(current_user.id, "password_change", payload.otp_code)

    current_user.password_hash = hash_password(payload.new_password)
    current_user.token_version += 1
    revoke_user_sessions(db, current_user.id)
    record_security_event(db, current_user.id, "password_changed", "Password rotated and all prior sessions revoked", request)
    db.commit()
    db.refresh(current_user)
    new_token = issue_session_token(db, current_user, request)
    return {
        "changed": True,
        "access_token": new_token,
        "token_type": "bearer",
        "message": "Password updated. All other sessions were signed out.",
    }


@router.patch("/account")
def update_account(
    payload: AccountUpdateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is not correct.")

    data = payload.model_dump(exclude_unset=True)
    new_email: str | None = None
    if "email" in data and data["email"] is not None:
        new_email = validate_gmail(str(data["email"]))
        if email_in_use(db, new_email, current_user.id):
            raise HTTPException(status_code=409, detail="Another account already uses this Gmail.")
    new_phone: str | None = None
    if "phone" in data and data["phone"] is not None:
        raw_phone = data["phone"].strip()
        if raw_phone:
            normalized = normalize_phone(raw_phone)
            if phone_in_use(db, normalized, current_user.id):
                raise HTTPException(status_code=409, detail="Another account already uses this mobile number.")
            new_phone = raw_phone
        else:
            new_phone = ""

    otp_meta = otp_store.verify(current_user.id, "account_change", payload.otp_code)
    if new_email and otp_meta.get("target_email") and otp_meta["target_email"] != new_email:
        raise HTTPException(
            status_code=400,
            detail="Email changed after requesting the code. Request a new security code for this Gmail.",
        )

    email_changed = False
    if new_email is not None and new_email != current_user.email:
        current_user.email = new_email
        email_changed = True
    if "name" in data and data["name"] is not None:
        name = data["name"].strip()
        if len(name) < 2:
            raise HTTPException(status_code=422, detail="Name must have at least 2 characters.")
        current_user.name = name
    if new_phone is not None:
        current_user.phone = new_phone

    new_token: str | None = None
    if email_changed:
        current_user.token_version += 1
        revoke_user_sessions(db, current_user.id)
    record_security_event(
        db,
        current_user.id,
        "account_updated",
        f"Updated account details{' (email rotated)' if email_changed else ''}",
        request,
    )
    db.commit()
    db.refresh(current_user)
    if email_changed:
        new_token = issue_session_token(db, current_user, request)
    return {"user": user_out(db, current_user), "access_token": new_token}


@router.get("/security")
def security_overview(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    current_jti = getattr(request.state, "auth_jti", "")
    sessions = list(
        db.scalars(
            select(AuthSession)
            .where(AuthSession.user_id == current_user.id, AuthSession.revoked_at.is_(None))
            .order_by(AuthSession.last_seen_at.desc())
        ).all()
    )
    active_sessions = []
    for sess in sessions:
        exp = as_utc(sess.expires_at)
        if exp is not None and exp <= now:
            continue
        active_sessions.append(
            {
                "jti": sess.jti,
                "is_current": sess.jti == current_jti,
                "ip_address": sess.ip_address or "local",
                "user_agent": sess.user_agent or "Browser",
                "created_at": iso(sess.created_at),
                "last_seen_at": iso(sess.last_seen_at),
                "expires_at": iso(sess.expires_at),
            }
        )
    logs = list(
        db.scalars(
            select(SecurityAuditLog)
            .where(SecurityAuditLog.user_id == current_user.id)
            .order_by(SecurityAuditLog.created_at.desc(), SecurityAuditLog.id.desc())
            .limit(15)
        ).all()
    )
    return {
        "is_gmail": is_gmail(current_user.email),
        "gmail_required_for_changes": True,
        "totp_enabled": bool(current_user.totp_enabled),
        "token_version": current_user.token_version,
        "active_sessions": active_sessions,
        "audit_logs": [
            {
                "id": row.id,
                "event_type": row.event_type,
                "ip_address": row.ip_address or "local",
                "detail": row.detail,
                "created_at": iso(row.created_at),
            }
            for row in logs
        ],
    }


@router.delete("/sessions/{jti}")
def revoke_session(
    jti: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_jti = getattr(request.state, "auth_jti", "")
    session = db.get(AuthSession, jti)
    if session is None or session.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Session not found.")
    if session.jti == current_jti:
        raise HTTPException(status_code=400, detail="Use Log out to end your current session.")
    if session.revoked_at is None:
        session.revoked_at = datetime.now(timezone.utc)
        record_security_event(db, current_user.id, "session_revoked", f"Revoked session {jti[:8]}", request)
        db.commit()
    return {"revoked": True, "jti": jti}


@router.post("/sessions/revoke-all")
def revoke_all_other_sessions(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.token_version += 1
    revoked_count = revoke_user_sessions(db, current_user.id)
    record_security_event(db, current_user.id, "sessions_revoked_all", f"Revoked {revoked_count} active sessions", request)
    db.commit()
    db.refresh(current_user)
    new_token = issue_session_token(db, current_user, request)
    return {"revoked_count": revoked_count, "access_token": new_token, "token_type": "bearer"}


@router.post("/totp/setup")
def setup_totp(
    payload: TotpSetupRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Generate a per-user TOTP secret for Google/Microsoft Authenticator (no Twilio needed)."""
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is not correct.")
    secret = generate_totp_secret()
    current_user.totp_secret = secret
    current_user.totp_enabled = False
    record_security_event(db, current_user.id, "totp_setup_started", "Generated Authenticator App setup secret", request)
    db.commit()
    return {
        "secret": secret,
        "otpauth_url": totp_uri(secret, current_user.email),
        "issuer": "SkillPulse",
    }


@router.post("/totp/enable")
def enable_totp(
    payload: TotpActionRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is not correct.")
    if not current_user.totp_secret:
        raise HTTPException(status_code=400, detail="Start Authenticator App setup first.")
    if not verify_totp(current_user.totp_secret, payload.code):
        raise HTTPException(status_code=400, detail="Incorrect 6-digit Authenticator code.")
    current_user.totp_enabled = True
    record_security_event(db, current_user.id, "totp_enabled", "Enabled Authenticator App 2FA", request)
    db.commit()
    db.refresh(current_user)
    return {"enabled": True, "user": user_out(db, current_user)}


@router.post("/totp/disable")
def disable_totp(
    payload: TotpActionRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is not correct.")
    if not current_user.totp_enabled or not verify_totp(current_user.totp_secret, payload.code):
        raise HTTPException(status_code=400, detail="Incorrect 6-digit Authenticator code.")
    current_user.totp_enabled = False
    current_user.totp_secret = ""
    record_security_event(db, current_user.id, "totp_disabled", "Disabled Authenticator App 2FA", request)
    db.commit()
    db.refresh(current_user)
    return {"enabled": False, "user": user_out(db, current_user)}


@router.post("/account/delete")
async def schedule_account_deletion(
    payload: DeleteAccountRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Schedule permanent deletion of this SkillPulse profile after a 24-hour recovery window."""
    if payload.confirmation.strip().upper() != "DELETE":
        raise HTTPException(status_code=422, detail="Type DELETE to confirm permanent account deletion.")
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is not correct.")

    otp_store.verify(current_user.id, "delete_account", payload.otp_code)

    now = datetime.now(timezone.utc)
    deadline = deletion_deadline(now)
    current_user.delete_requested_at = now
    current_user.scheduled_delete_at = deadline
    current_user.token_version += 1
    revoke_user_sessions(db, current_user.id)
    record_security_event(
        db,
        current_user.id,
        "account_deletion_scheduled",
        f"Scheduled permanent deletion at {deadline.isoformat()} (24h recovery window)",
        request,
    )
    db.commit()

    if email_configured():
        subject = "SkillPulse account deletion scheduled (24-hour recovery window)"
        text = (
            f"Your SkillPulse profile ({current_user.email}) is scheduled for permanent deletion at "
            f"{deadline.strftime('%Y-%m-%d %H:%M UTC')}. Your Google/Gmail account itself is NOT affected. "
            "Sign in and choose 'Recover deleted account' within 24 hours to cancel deletion, or wait 24 hours "
            "to register a new SkillPulse account with this Gmail."
        )
        html = (
            f"<p>Your SkillPulse profile (<strong>{current_user.email}</strong>) is scheduled for permanent deletion "
            f"at <strong>{deadline.strftime('%Y-%m-%d %H:%M UTC')}</strong>.</p>"
            "<p>Your Google / Gmail account itself is <strong>not</strong> deleted—only your SkillPulse app profile.</p>"
            "<p>You have <strong>24 hours</strong> to sign in and recover this profile. After 24 hours, all profile "
            "data is permanently erased and you may create a brand-new SkillPulse account using the same Gmail.</p>"
        )
        await _send_email(current_user.email, subject, html, text)

    return {
        "scheduled": True,
        "delete_requested_at": iso(now),
        "scheduled_delete_at": iso(deadline),
        "grace_hours": DELETE_GRACE_HOURS,
        "message": (
            "Your SkillPulse account is scheduled for permanent deletion in 24 hours. "
            "Your Google account is untouched. Recover it within 24 hours from Sign In, or register fresh after 24 hours."
        ),
    }
