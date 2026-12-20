import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import get_current_user
from ..models import AuthSession, ProviderProfile, SeekerProfile, User, UserInterest
from ..schemas import (
    ForgotPasswordOtpRequest,
    ForgotPasswordResetRequest,
    LoginRequest,
    OtpRequest,
    OtpVerifyRequest,
    RecoverAccountRequest,
    RegisterOtpRequest,
    RegisterRequest,
)
from ..security import (
    LOCKOUT_MINUTES,
    MAX_FAILED_LOGINS,
    as_utc,
    email_in_use,
    hash_password,
    issue_session_token,
    otp_store,
    phone_in_use,
    record_security_event,
    revoke_user_sessions,
    validate_gmail,
    validate_strong_password,
    verify_password,
)
from ..serializers import user_out
from ..services import taxonomy
from ..services.account_lifecycle import (
    is_pending_deletion,
    purge_expired_deleted_accounts,
    remaining_recovery_text,
)
from ..services.firebase_auth import verify_firebase_id_token
from ..services.matcher import profile_vector
from ..services.notify import (
    deliver_dual_otp,
    email_configured,
    log_terminal_otps,
    mask_email,
    mask_phone,
    normalize_phone,
    sms_configured,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication & Onboarding"])


def _valid_interests(values: list[str]) -> list[str]:
    allowed = set(taxonomy.domains())
    result: list[str] = []
    for value in values:
        if value in allowed and value not in result:
            result.append(value)
    return result


def _normalized_mobile_required(raw_phone: str) -> str:
    phone = normalize_phone(raw_phone)
    digits = re.sub(r"\D", "", phone)
    if len(digits) < 10:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A valid mobile number (at least 10 digits) is required for dual OTP verification.",
        )
    return phone


async def _send_dual_otp_exchange(
    subject_key: str | int,
    purpose: str,
    email: str,
    raw_phone: str,
    purpose_label: str,
    metadata: dict | None = None,
    totp_enabled: bool = False,
) -> dict:
    phone = normalize_phone(raw_phone) if raw_phone.strip() else ""
    if not phone:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A saved mobile number is required for verification.",
        )
    has_sms = sms_configured()
    has_email = email_configured()
    has_firebase = settings.firebase_enabled
    if has_sms:
        verification_mode = "dual_sms"
    elif has_firebase and not settings.otp_dev_mode:
        verification_mode = "firebase_phone"
    elif totp_enabled:
        verification_mode = "email_plus_totp"
    elif has_email and not settings.otp_dev_mode:
        verification_mode = "email_only"
    else:
        verification_mode = "dual_sms"

    merged_meta = {"verification_mode": verification_mode, **(metadata or {})}
    if verification_mode == "dual_sms":
        email_code, phone_code = otp_store.issue_dual(subject_key, purpose, metadata=merged_meta)
        delivery = await deliver_dual_otp(
            email,
            phone,
            email_code,
            phone_code,
            settings.otp_expire_minutes,
            purpose_label=purpose_label,
        )
        delivered_ok = delivery["email"] and delivery["sms"]
    else:
        email_code = otp_store.issue(subject_key, purpose, metadata=merged_meta)
        phone_code = ""
        delivery = await deliver_dual_otp(
            email,
            "",
            email_code,
            "",
            settings.otp_expire_minutes,
            purpose_label=purpose_label,
        )
        delivered_ok = delivery["email"]

    # When Firebase Phone Auth handles real SMS + Google Gmail popup can verify email,
    # only fail closed if no external delivery OR Firebase email fallback is available.
    email_via_firebase = has_firebase and not delivery["email"]
    dev_mode = settings.otp_dev_mode and not delivered_ok
    if not delivered_ok and not settings.otp_dev_mode:
        if settings.otp_require_external and not email_via_firebase:
            otp_store.discard(subject_key, purpose)
            reason = " ".join(delivery["errors"]) if delivery["errors"] else "Email and SMS providers are not configured."
            raise HTTPException(
                status_code=502,
                detail=f"Real-time OTP delivery failed: {reason}",
            )
        if not settings.otp_require_external:
            log_terminal_otps(
                purpose_label,
                email,
                email_code,
                delivery["email"],
                phone if verification_mode == "dual_sms" else "",
                phone_code,
                delivery["sms"],
            )
    return {
        "sent": True,
        "dual_channel": verification_mode != "email_only",
        "verification_mode": verification_mode,
        "firebase_phone": verification_mode == "firebase_phone",
        "email_via_firebase": email_via_firebase,
        "channels": {"email": delivery["email"], "sms": delivery["sms"] or verification_mode == "firebase_phone"},
        "terminal_fallback": not delivered_ok and not dev_mode and not email_via_firebase,
        "masked_email": mask_email(email),
        "masked_phone": mask_phone(phone),
        "expires_in": settings.otp_expire_minutes * 60,
        "resend_after": settings.otp_resend_seconds,
        "dev_email_code": email_code if (dev_mode and not delivery["email"]) else None,
        "dev_phone_code": phone_code if (verification_mode == "dual_sms" and dev_mode and not delivery["sms"]) else None,
        "providers_configured": {"email": has_email, "sms": has_sms},
        "delivery_errors": [] if email_via_firebase else delivery["errors"],
    }


def _verify_auth_exchange(
    subject_key: str | int,
    purpose: str,
    email: str,
    phone: str,
    email_code: str = "",
    phone_code: str = "",
    firebase_phone_id_token: str = "",
    firebase_email_id_token: str = "",
    totp_secret: str = "",
) -> dict:
    email_preverified = False
    phone_preverified = False
    if firebase_email_id_token.strip():
        verify_firebase_id_token(
            firebase_email_id_token,
            expected_email=email,
            require_verified_email=True,
        )
        email_preverified = True
    if firebase_phone_id_token.strip():
        verify_firebase_id_token(
            firebase_phone_id_token,
            expected_phone=phone,
        )
        phone_preverified = True
    return otp_store.verify_exchange(
        subject_key,
        purpose,
        email_code,
        phone_code,
        totp_secret=totp_secret,
        email_preverified=email_preverified,
        phone_preverified=phone_preverified,
    )


@router.post("/register/otp")
async def request_register_otp(payload: RegisterOtpRequest, db: Session = Depends(get_db)):
    """Step 1 of registration: validate Gmail + strong password + phone, then exchange dual Email & Phone OTPs."""
    purge_expired_deleted_accounts(db)
    email = validate_gmail(payload.email)
    validate_strong_password(payload.password, email)
    phone = _normalized_mobile_required(payload.phone)
    if email_in_use(db, email):
        existing = db.scalars(select(User).where(User.email == email)).first()
        if existing is not None and is_pending_deletion(existing):
            rem = remaining_recovery_text(existing.scheduled_delete_at)
            raise HTTPException(
                status_code=409,
                detail=f"This Gmail is inside a 24-hour deletion recovery window ({rem} remaining). Recover the account from Sign In or try registering again after 24 hours.",
            )
        raise HTTPException(status_code=409, detail="An account with this Gmail already exists.")
    if phone_in_use(db, phone):
        raise HTTPException(status_code=409, detail="An account with this mobile number already exists.")
    return await _send_dual_otp_exchange(
        f"reg:{email}",
        "register",
        email,
        phone,
        "account creation",
        metadata={"phone": phone},
    )


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    purge_expired_deleted_accounts(db)
    email = validate_gmail(payload.email)
    validate_strong_password(payload.password, email)
    phone = _normalized_mobile_required(payload.phone)
    if email_in_use(db, email):
        existing = db.scalars(select(User).where(User.email == email)).first()
        if existing is not None and is_pending_deletion(existing):
            rem = remaining_recovery_text(existing.scheduled_delete_at)
            raise HTTPException(
                status_code=409,
                detail=f"This Gmail is inside a 24-hour deletion recovery window ({rem} remaining). Recover it from Sign In or register again after 24 hours.",
            )
        raise HTTPException(status_code=409, detail="An account with this Gmail already exists.")
    if phone_in_use(db, phone):
        raise HTTPException(status_code=409, detail="An account with this mobile number already exists.")
    if payload.role == "job_provider" and not payload.company_name.strip():
        raise HTTPException(status_code=422, detail="Company name is required for provider accounts.")
    if payload.role == "job_seeker" and (not payload.college.strip() or not payload.degree.strip()):
        raise HTTPException(status_code=422, detail="College and degree are required for job seeker accounts.")

    _verify_auth_exchange(
        f"reg:{email}",
        "register",
        email,
        phone,
        payload.email_code,
        payload.phone_code,
        firebase_phone_id_token=payload.firebase_phone_id_token,
        firebase_email_id_token=payload.firebase_email_id_token,
    )

    user = User(
        role=payload.role,
        name=payload.name.strip(),
        email=email,
        phone=phone,
        password_hash=hash_password(payload.password),
        avatar_url=payload.avatar_url.strip(),
        cover_url=payload.cover_url.strip(),
        headline=payload.headline.strip(),
        bio=payload.bio.strip(),
    )
    db.add(user)
    db.flush()

    interests = _valid_interests(payload.interests)
    for domain in interests:
        db.add(UserInterest(user_id=user.id, domain_tag=domain))

    if payload.role == "job_seeker":
        seeker = SeekerProfile(
            user_id=user.id,
            college=payload.college.strip(),
            degree=payload.degree.strip(),
            grad_year=payload.grad_year,
            portfolio_url=payload.portfolio_url.strip(),
            github_url=payload.github_url.strip(),
            resume_url="",
            resume_text="",
            skills_json=[],
        )
        db.add(seeker)
        db.flush()
        # Cold-start vector comes from the Interest Matrix, degree and headline.
        profile_vector(db, user, seeker)
    else:
        provider = ProviderProfile(
            user_id=user.id,
            company_name=payload.company_name.strip(),
            industry=payload.industry.strip(),
            website_url=payload.website_url.strip(),
            company_size=payload.company_size.strip(),
            location=payload.location.strip(),
            is_verified=False,
        )
        db.add(provider)

    record_security_event(db, user.id, "account_registered", f"Registered {user.role} via dual Email+Phone OTP ({email})", request)
    db.commit()
    db.refresh(user)
    token = issue_session_token(db, user, request)
    return {"access_token": token, "token_type": "bearer", "user": user_out(db, user)}


@router.post("/login")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    purge_expired_deleted_accounts(db)
    email = payload.email.lower().strip()
    user = db.scalars(select(User).where(User.email == email)).first()
    now = datetime.now(timezone.utc)
    if user is not None:
        locked_until = as_utc(user.locked_until)
        if locked_until is not None and locked_until > now:
            remaining = max(1, int((locked_until - now).total_seconds()))
            raise HTTPException(
                status_code=status.HTTP_423_LOCKED,
                detail=f"Account temporarily locked after repeated failed attempts. Try again in {remaining}s.",
            )

    if user is None or not verify_password(payload.password, user.password_hash):
        if user is not None:
            user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
            if user.failed_login_attempts >= MAX_FAILED_LOGINS:
                user.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
                user.failed_login_attempts = 0
                record_security_event(
                    db,
                    user.id,
                    "login_locked",
                    f"Locked for {LOCKOUT_MINUTES}m after {MAX_FAILED_LOGINS} failed attempts",
                    request,
                )
            else:
                record_security_event(
                    db,
                    user.id,
                    "login_failed",
                    f"Failed password attempt ({user.failed_login_attempts}/{MAX_FAILED_LOGINS})",
                    request,
                )
            db.commit()
        raise HTTPException(status_code=401, detail="Email or password is not correct.")

    if is_pending_deletion(user):
        rem = remaining_recovery_text(user.scheduled_delete_at)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account is scheduled for permanent deletion ({rem} remaining to recover). Use 'Recover deleted account' to restore it.",
        )

    user.failed_login_attempts = 0
    user.locked_until = None
    record_security_event(db, user.id, "login_success", "Signed in with password", request)
    db.commit()
    token = issue_session_token(db, user, request)
    return {"access_token": token, "token_type": "bearer", "user": user_out(db, user)}


@router.get("/me")
def me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return user_out(db, current_user)


@router.post("/logout")
def logout(request: Request, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    jti = getattr(request.state, "auth_jti", "")
    if jti:
        session = db.get(AuthSession, jti)
        if session is not None and session.user_id == current_user.id and session.revoked_at is None:
            session.revoked_at = datetime.now(timezone.utc)
    record_security_event(db, current_user.id, "logout", "Signed out current session", request)
    db.commit()
    return {"logged_out": True}


def _find_user_by_identifier(db: Session, identifier: str) -> User | None:
    ident = identifier.strip()
    if not ident:
        return None
    if "@" in ident:
        return db.scalars(select(User).where(User.email == ident.lower())).first()
    wanted = normalize_phone(ident)
    wanted_digits = re.sub(r"\D", "", wanted)
    if len(wanted_digits) < 10:
        return None
    for user in db.scalars(select(User).where(User.phone != "")).all():
        stored = normalize_phone(user.phone)
        if stored == wanted:
            return user
    return None


@router.post("/otp/request")
async def request_login_otp(payload: OtpRequest, request: Request, db: Session = Depends(get_db)):
    """Send separate 6-digit sign-in codes to BOTH the account email AND mobile number."""
    purge_expired_deleted_accounts(db)
    user = _find_user_by_identifier(db, payload.identifier)
    if user is None:
        raise HTTPException(status_code=404, detail="No account matches this email or mobile number.")
    if is_pending_deletion(user):
        rem = remaining_recovery_text(user.scheduled_delete_at)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account is scheduled for permanent deletion ({rem} remaining to recover). Recover it from Sign In first.",
        )
    now = datetime.now(timezone.utc)
    locked_until = as_utc(user.locked_until)
    if locked_until is not None and locked_until > now:
        remaining = max(1, int((locked_until - now).total_seconds()))
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail=f"Account temporarily locked. Try again in {remaining}s.",
        )

    result = await _send_dual_otp_exchange(
        user.id,
        "login",
        user.email,
        user.phone,
        "sign-in",
        totp_enabled=bool(user.totp_enabled and user.totp_secret),
    )
    record_security_event(db, user.id, "login_otp_requested", "Requested sign-in OTP verification", request)
    db.commit()
    return result


@router.post("/otp/verify")
def verify_login_otp(payload: OtpVerifyRequest, request: Request, db: Session = Depends(get_db)):
    """Verify email code (plus SMS or Authenticator code when active) to sign in."""
    user = _find_user_by_identifier(db, payload.identifier)
    if user is None:
        raise HTTPException(status_code=400, detail="Invalid or expired codes.")
    _verify_auth_exchange(
        user.id,
        "login",
        user.email,
        user.phone,
        payload.email_code,
        payload.phone_code,
        firebase_phone_id_token=payload.firebase_phone_id_token,
        firebase_email_id_token=payload.firebase_email_id_token,
        totp_secret=user.totp_secret if user.totp_enabled else "",
    )
    if is_pending_deletion(user):
        rem = remaining_recovery_text(user.scheduled_delete_at)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account is scheduled for permanent deletion ({rem} remaining to recover). Use 'Recover deleted account' to restore it.",
        )

    user.failed_login_attempts = 0
    user.locked_until = None
    record_security_event(db, user.id, "login_otp_success", "Signed in with verified OTP", request)
    db.commit()
    token = issue_session_token(db, user, request)
    return {"access_token": token, "token_type": "bearer", "user": user_out(db, user)}


@router.post("/forgot-password/otp")
async def request_forgot_password_otp(
    payload: ForgotPasswordOtpRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Send reset verification codes for the account."""
    purge_expired_deleted_accounts(db)
    user = _find_user_by_identifier(db, payload.identifier)
    if user is None:
        raise HTTPException(status_code=404, detail="No account matches this email or mobile number.")
    if is_pending_deletion(user):
        rem = remaining_recovery_text(user.scheduled_delete_at)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account is scheduled for permanent deletion ({rem} remaining to recover). Recover it from Sign In first.",
        )
    result = await _send_dual_otp_exchange(
        user.id,
        "forgot_password",
        user.email,
        user.phone,
        "password reset",
        totp_enabled=bool(user.totp_enabled and user.totp_secret),
    )
    record_security_event(db, user.id, "forgot_password_otp_requested", "Requested password reset OTP", request)
    db.commit()
    return result


@router.post("/forgot-password/reset")
def reset_forgot_password(
    payload: ForgotPasswordResetRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Verify reset codes, set a strong password, and rotate all sessions."""
    user = _find_user_by_identifier(db, payload.identifier)
    if user is None:
        raise HTTPException(status_code=400, detail="Invalid or expired reset codes.")
    validate_strong_password(payload.new_password, user.email)
    _verify_auth_exchange(
        user.id,
        "forgot_password",
        user.email,
        user.phone,
        payload.email_code,
        payload.phone_code,
        firebase_phone_id_token=payload.firebase_phone_id_token,
        firebase_email_id_token=payload.firebase_email_id_token,
        totp_secret=user.totp_secret if user.totp_enabled else "",
    )

    user.password_hash = hash_password(payload.new_password)
    if is_pending_deletion(user):
        rem = remaining_recovery_text(user.scheduled_delete_at)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account is scheduled for permanent deletion ({rem} remaining to recover). Use 'Recover deleted account' to restore it.",
        )

    user.failed_login_attempts = 0
    user.locked_until = None
    user.token_version += 1
    revoke_user_sessions(db, user.id)
    record_security_event(db, user.id, "password_reset", "Reset password via dual Email+Phone OTP", request)
    db.commit()
    db.refresh(user)
    token = issue_session_token(db, user, request)
    return {
        "reset": True,
        "access_token": token,
        "token_type": "bearer",
        "user": user_out(db, user),
        "message": "Password reset successfully. All prior sessions were signed out.",
    }


@router.post("/account/recover")
def recover_deleted_account(
    payload: RecoverAccountRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Restore a SkillPulse account within its 24-hour deletion grace window."""
    purge_expired_deleted_accounts(db)
    user = _find_user_by_identifier(db, payload.identifier)
    now = datetime.now(timezone.utc)
    if user is not None:
        locked_until = as_utc(user.locked_until)
        if locked_until is not None and locked_until > now:
            remaining = max(1, int((locked_until - now).total_seconds()))
            raise HTTPException(
                status_code=status.HTTP_423_LOCKED,
                detail=f"Account temporarily locked. Try again in {remaining}s.",
            )

    if user is None or not verify_password(payload.password, user.password_hash):
        if user is not None:
            user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
            if user.failed_login_attempts >= MAX_FAILED_LOGINS:
                user.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
                user.failed_login_attempts = 0
            db.commit()
        raise HTTPException(
            status_code=401,
            detail="Credentials are invalid or the 24-hour recovery window has expired (you can create a new account now).",
        )

    was_scheduled = user.scheduled_delete_at is not None
    user.delete_requested_at = None
    user.scheduled_delete_at = None
    user.failed_login_attempts = 0
    user.locked_until = None
    if was_scheduled:
        record_security_event(db, user.id, "account_recovered", "Cancelled 24h account deletion and restored profile", request)
    db.commit()
    db.refresh(user)
    token = issue_session_token(db, user, request)
    return {
        "recovered": True,
        "access_token": token,
        "token_type": "bearer",
        "user": user_out(db, user),
        "message": "Your SkillPulse account has been restored cleanly.",
    }
