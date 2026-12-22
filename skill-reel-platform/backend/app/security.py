import base64
import hashlib
import hmac
import re
import secrets
import struct
import threading
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import jwt
from fastapi import HTTPException, Request, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from .config import settings

PBKDF2_ITERATIONS = 240_000
MAX_FAILED_LOGINS = 5
LOCKOUT_MINUTES = 5

_GMAIL_PATTERN = re.compile(r"^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?@(?:gmail|googlemail)\.com$")
_SPECIAL_PATTERN = re.compile(r"[^A-Za-z0-9\s]")


def as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def validate_gmail(email: str) -> str:
    """Enforce Gmail-only addresses (@gmail.com / @googlemail.com) and return normalized lowercase email."""
    cleaned = email.strip().lower()
    if not _GMAIL_PATTERN.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Only Gmail accounts (@gmail.com) are allowed.",
        )
    local, domain = cleaned.split("@", 1)
    if domain == "googlemail.com":
        cleaned = f"{local}@gmail.com"
    return cleaned


def canonical_gmail(email: str) -> str:
    """Canonical Gmail key (ignores dots and +alias tags in local-part) to prevent duplicate account aliases."""
    cleaned = email.strip().lower()
    if "@" not in cleaned:
        return cleaned
    local, domain = cleaned.split("@", 1)
    if domain in {"gmail.com", "googlemail.com"}:
        local = local.split("+", 1)[0].replace(".", "")
        domain = "gmail.com"
    return f"{local}@{domain}"


def is_gmail(email: str) -> bool:
    cleaned = email.strip().lower()
    return bool(_GMAIL_PATTERN.match(cleaned))


def email_in_use(db: Session, email: str, exclude_user_id: int | None = None) -> bool:
    from .models import User

    cleaned = email.strip().lower()
    exact_stmt = select(User.id).where(func.lower(User.email) == cleaned)
    if exclude_user_id is not None:
        exact_stmt = exact_stmt.where(User.id != exclude_user_id)
    if db.scalars(exact_stmt).first() is not None:
        return True

    wanted_canonical = canonical_gmail(cleaned)
    rows = db.execute(select(User.id, User.email)).all()
    for uid, row_email in rows:
        if exclude_user_id is not None and uid == exclude_user_id:
            continue
        if canonical_gmail(row_email) == wanted_canonical:
            return True
    return False


def phone_in_use(db: Session, normalized_phone: str, exclude_user_id: int | None = None) -> bool:
    from .models import User
    from .services.notify import normalize_phone

    if not normalized_phone:
        return False
    exact_stmt = select(User.id).where(User.phone == normalized_phone)
    if exclude_user_id is not None:
        exact_stmt = exact_stmt.where(User.id != exclude_user_id)
    if db.scalars(exact_stmt).first() is not None:
        return True

    rows = db.execute(select(User.id, User.phone).where(User.phone != "")).all()
    for uid, row_phone in rows:
        if exclude_user_id is not None and uid == exclude_user_id:
            continue
        if normalize_phone(row_phone) == normalized_phone:
            return True
    return False


def validate_strong_password(password: str, email: str = "") -> str:
    """Enforce multi-character-class strong password policy."""
    if len(password) < 8 or len(password) > 128:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Password must be between 8 and 128 characters.",
        )
    missing: list[str] = []
    if not re.search(r"[A-Z]", password):
        missing.append("an uppercase letter")
    if not re.search(r"[a-z]", password):
        missing.append("a lowercase letter")
    if not re.search(r"\d", password):
        missing.append("a number")
    if not _SPECIAL_PATTERN.search(password):
        missing.append("a special character")
    if missing:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Password must include {', '.join(missing)}.",
        )
    local = email.strip().lower().split("@", 1)[0]
    if len(local) >= 4 and local in password.lower():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Password cannot contain your email name.",
        )
    return password


def hash_password(password: str) -> str:
    """Hash a password with PBKDF2-HMAC-SHA256 and a per-user random salt."""
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, iterations, salt, expected = stored.split("$")
        if scheme != "pbkdf2_sha256":
            return False
        digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), int(iterations))
        return hmac.compare_digest(digest.hex(), expected)
    except (ValueError, TypeError):
        return False


def create_access_token(
    user_id: int,
    role: str,
    token_version: int = 1,
    jti: str | None = None,
    email: str = "",
    name: str = "",
) -> tuple[str, str, datetime]:
    now = datetime.now(timezone.utc)
    token_jti = jti or secrets.token_hex(16)
    expires_at = now + timedelta(minutes=settings.access_token_expire_minutes)
    payload: dict[str, str | int] = {
        "sub": str(user_id),
        "role": role,
        "tv": token_version,
        "jti": token_jti,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    if email:
        payload["email"] = email
    if name:
        payload["name"] = name
    encoded = jwt.encode(payload, settings.secret_key, algorithm="HS256")
    return encoded, token_jti, expires_at


def decode_access_token(token: str) -> dict:
    return jwt.decode(token, settings.secret_key, algorithms=["HS256"])


def sha256_hex(parts: list[bytes]) -> str:
    h = hashlib.sha256()
    for part in parts:
        h.update(part)
    return h.hexdigest()


def generate_totp_secret() -> str:
    """Generate a 160-bit Base32 TOTP secret compatible with Google/Microsoft Authenticator."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def totp_uri(secret: str, email: str, issuer: str = "SkillPulse") -> str:
    label = quote(f"{issuer}:{email}")
    return f"otpauth://totp/{label}?secret={secret}&issuer={quote(issuer)}&algorithm=SHA1&digits=6&period=30"


def totp_code_at(secret: str, timestamp: float | None = None, step: int = 30, digits: int = 6) -> str:
    padded = secret.strip().upper().replace(" ", "")
    padded += "=" * ((8 - len(padded) % 8) % 8)
    key = base64.b32decode(padded, casefold=True)
    counter = int((timestamp if timestamp is not None else time.time()) // step)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    binary = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{binary % (10 ** digits):0{digits}d}"


def verify_totp(secret: str, raw_code: str, window: int = 1, now: float | None = None) -> bool:
    if not secret:
        return False
    code = re.sub(r"\D", "", raw_code.strip())
    if len(code) != 6:
        return False
    ts = now if now is not None else time.time()
    for offset in range(-window, window + 1):
        try:
            expected = totp_code_at(secret, timestamp=ts + offset * 30)
        except Exception:
            return False
        if hmac.compare_digest(expected, code):
            return True
    return False


def client_ip(request: Request | None) -> str:
    if request is None:
        return ""
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()[:64]
    return (request.client.host if request.client else "")[:64]


def issue_session_token(db: Session, user, request: Request | None = None) -> str:
    """Create a stateful AuthSession row and return its signed JWT."""
    from .models import AuthSession

    token, jti, expires_at = create_access_token(
        user.id,
        user.role,
        token_version=user.token_version,
        email=user.email,
        name=user.name,
    )
    ua = (request.headers.get("user-agent", "") if request else "")[:300]
    db.add(
        AuthSession(
            jti=jti,
            user_id=user.id,
            token_version=user.token_version,
            user_agent=ua,
            ip_address=client_ip(request),
            expires_at=expires_at,
        )
    )
    db.commit()
    return token


def revoke_user_sessions(db: Session, user_id: int, except_jti: str | None = None) -> int:
    """Revoke active sessions for a user (optionally keeping one active jti)."""
    from .models import AuthSession

    now = datetime.now(timezone.utc)
    stmt = update(AuthSession).where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
    if except_jti:
        stmt = stmt.where(AuthSession.jti != except_jti)
    res = db.execute(stmt.values(revoked_at=now))
    return int(res.rowcount or 0)


def record_security_event(
    db: Session,
    user_id: int | None,
    event_type: str,
    detail: str = "",
    request: Request | None = None,
) -> None:
    from .models import SecurityAuditLog

    db.add(
        SecurityAuditLog(
            user_id=user_id,
            event_type=event_type[:60],
            ip_address=client_ip(request),
            detail=detail[:500],
        )
    )


class OtpStore:
    """In-memory one-time code store supporting single and dual-channel (email + phone) OTP exchange."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._codes: dict[str, dict] = {}

    @staticmethod
    def _hash(subject_key: str | int, purpose: str, code: str) -> str:
        return hashlib.sha256(f"{settings.secret_key}:{subject_key}:{purpose}:{code}".encode("utf-8")).hexdigest()

    def _purge(self, now: float) -> None:
        for key in [k for k, v in self._codes.items() if v["expires_at"] < now]:
            self._codes.pop(key, None)

    def issue(self, subject_key: str | int, purpose: str, metadata: dict | None = None) -> str:
        key = f"{subject_key}:{purpose}"
        now = time.time()
        code = f"{secrets.randbelow(1_000_000):06d}"
        with self._lock:
            self._purge(now)
            latest = self._codes.get(key)
            if latest is not None:
                wait = int(settings.otp_resend_seconds - (now - latest["created_at"]))
                if wait > 0:
                    raise HTTPException(
                        status_code=429,
                        detail=f"Please wait {wait} seconds before requesting a new code.",
                    )
            self._codes[key] = {
                "code_hash": self._hash(subject_key, purpose, code),
                "created_at": now,
                "expires_at": now + settings.otp_expire_minutes * 60,
                "attempts": 0,
                "metadata": metadata or {},
            }
        return code

    def issue_dual(self, subject_key: str | int, purpose: str, metadata: dict | None = None) -> tuple[str, str]:
        key = f"{subject_key}:{purpose}"
        now = time.time()
        email_code = f"{secrets.randbelow(1_000_000):06d}"
        phone_code = f"{secrets.randbelow(1_000_000):06d}"
        if phone_code == email_code:
            phone_code = f"{(int(email_code) + 137) % 1_000_000:06d}"
        with self._lock:
            self._purge(now)
            latest = self._codes.get(key)
            if latest is not None:
                wait = int(settings.otp_resend_seconds - (now - latest["created_at"]))
                if wait > 0:
                    raise HTTPException(
                        status_code=429,
                        detail=f"Please wait {wait} seconds before requesting new codes.",
                    )
            self._codes[key] = {
                "email_hash": self._hash(subject_key, f"{purpose}:email", email_code),
                "phone_hash": self._hash(subject_key, f"{purpose}:phone", phone_code),
                "created_at": now,
                "expires_at": now + settings.otp_expire_minutes * 60,
                "attempts": 0,
                "metadata": metadata or {},
            }
        return email_code, phone_code

    def discard(self, subject_key: str | int, purpose: str) -> None:
        with self._lock:
            self._codes.pop(f"{subject_key}:{purpose}", None)

    def verify(self, subject_key: str | int, purpose: str, raw_code: str) -> dict:
        key = f"{subject_key}:{purpose}"
        now = time.time()
        code = re.sub(r"\D", "", raw_code.strip())
        with self._lock:
            entry = self._codes.get(key)
            if entry is None or "code_hash" not in entry:
                raise HTTPException(status_code=400, detail="Request a new security code first.")
            if entry["expires_at"] < now:
                self._codes.pop(key, None)
                raise HTTPException(status_code=400, detail="This security code has expired. Request a new code.")
            if entry["attempts"] >= settings.otp_max_attempts:
                self._codes.pop(key, None)
                raise HTTPException(status_code=400, detail="Too many incorrect attempts. Request a new code.")
            if not hmac.compare_digest(entry["code_hash"], self._hash(subject_key, purpose, code)):
                entry["attempts"] += 1
                remaining = max(0, settings.otp_max_attempts - entry["attempts"])
                if remaining == 0:
                    self._codes.pop(key, None)
                    raise HTTPException(status_code=400, detail="Too many incorrect attempts. Request a new code.")
                raise HTTPException(
                    status_code=400,
                    detail=f"Incorrect security code. {remaining} attempt{'s' if remaining != 1 else ''} left.",
                )
            metadata = dict(entry.get("metadata") or {})
            self._codes.pop(key, None)
            return metadata

    def verify_dual(
        self,
        subject_key: str | int,
        purpose: str,
        raw_email_code: str,
        raw_phone_code: str,
    ) -> dict:
        key = f"{subject_key}:{purpose}"
        now = time.time()
        email_code = re.sub(r"\D", "", raw_email_code.strip())
        phone_code = re.sub(r"\D", "", raw_phone_code.strip())
        with self._lock:
            entry = self._codes.get(key)
            if entry is None or "email_hash" not in entry:
                raise HTTPException(status_code=400, detail="Request new email and phone verification codes first.")
            if entry["expires_at"] < now:
                self._codes.pop(key, None)
                raise HTTPException(status_code=400, detail="These verification codes have expired. Request new codes.")
            if entry["attempts"] >= settings.otp_max_attempts:
                self._codes.pop(key, None)
                raise HTTPException(status_code=400, detail="Too many incorrect attempts. Request new codes.")
            email_ok = hmac.compare_digest(entry["email_hash"], self._hash(subject_key, f"{purpose}:email", email_code))
            phone_ok = hmac.compare_digest(entry["phone_hash"], self._hash(subject_key, f"{purpose}:phone", phone_code))
            if not (email_ok and phone_ok):
                entry["attempts"] += 1
                remaining = max(0, settings.otp_max_attempts - entry["attempts"])
                if remaining == 0:
                    self._codes.pop(key, None)
                    raise HTTPException(status_code=400, detail="Too many incorrect attempts. Request new codes.")
                bad = "email" if not email_ok and phone_ok else "mobile" if not phone_ok and email_ok else "email and mobile"
                raise HTTPException(
                    status_code=400,
                    detail=f"Incorrect {bad} verification code. {remaining} attempt{'s' if remaining != 1 else ''} left.",
                )
            metadata = dict(entry.get("metadata") or {})
            self._codes.pop(key, None)
            return metadata

    def verify_exchange(
        self,
        subject_key: str | int,
        purpose: str,
        raw_email_code: str,
        raw_phone_code: str = "",
        totp_secret: str = "",
        email_preverified: bool = False,
        phone_preverified: bool = False,
    ) -> dict:
        key = f"{subject_key}:{purpose}"
        now = time.time()
        email_code = re.sub(r"\D", "", (raw_email_code or "").strip())
        phone_code = re.sub(r"\D", "", (raw_phone_code or "").strip())
        with self._lock:
            entry = self._codes.get(key)
            if entry is None:
                raise HTTPException(status_code=400, detail="Request new verification codes first.")
            if entry["expires_at"] < now:
                self._codes.pop(key, None)
                raise HTTPException(status_code=400, detail="These verification codes have expired. Request new codes.")
            if entry["attempts"] >= settings.otp_max_attempts:
                self._codes.pop(key, None)
                raise HTTPException(status_code=400, detail="Too many incorrect attempts. Request new codes.")

            mode = "dual_sms" if "email_hash" in entry else str(entry.get("metadata", {}).get("verification_mode", "email_only"))

            if "email_hash" in entry:
                email_ok = email_preverified or hmac.compare_digest(
                    entry["email_hash"], self._hash(subject_key, f"{purpose}:email", email_code)
                )
                phone_ok = phone_preverified or hmac.compare_digest(
                    entry["phone_hash"], self._hash(subject_key, f"{purpose}:phone", phone_code)
                )
                bad_msg = "email" if not email_ok and phone_ok else "mobile" if not phone_ok and email_ok else "email and mobile"
            else:
                email_ok = email_preverified or hmac.compare_digest(entry["code_hash"], self._hash(subject_key, purpose, email_code))
                if mode == "firebase_phone":
                    phone_ok = phone_preverified or (bool(totp_secret) and verify_totp(totp_secret, raw_phone_code))
                    bad_msg = "email" if not email_ok and phone_ok else "mobile SMS OTP" if not phone_ok and email_ok else "email and mobile SMS"
                elif mode == "email_plus_totp":
                    phone_ok = phone_preverified or verify_totp(totp_secret, raw_phone_code)
                    bad_msg = "email" if not email_ok and phone_ok else "Authenticator App" if not phone_ok and email_ok else "email and Authenticator App"
                else:
                    phone_ok = True
                    bad_msg = "security"

            if not (email_ok and phone_ok):
                entry["attempts"] += 1
                remaining = max(0, settings.otp_max_attempts - entry["attempts"])
                if remaining == 0:
                    self._codes.pop(key, None)
                    raise HTTPException(status_code=400, detail="Too many incorrect attempts. Request new codes.")
                raise HTTPException(
                    status_code=400,
                    detail=f"Incorrect {bad_msg} verification code. {remaining} attempt{'s' if remaining != 1 else ''} left.",
                )

            metadata = dict(entry.get("metadata") or {})
            self._codes.pop(key, None)
            return metadata


def create_otp_token(
    subject_key: str | int,
    purpose: str,
    code: str,
    metadata: dict | None = None,
) -> str:
    """Create a short-lived signed challenge token so serverless containers verify email OTPs statelessly."""
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=settings.otp_expire_minutes)
    payload = {
        "kind": "otp_challenge",
        "sub": str(subject_key),
        "purpose": purpose,
        "code_hash": OtpStore._hash(subject_key, purpose, code),
        "meta": metadata or {},
        "exp": int(expires_at.timestamp()),
    }
    return jwt.encode(payload, settings.secret_key, algorithm="HS256")


def verify_otp_token(
    otp_token: str,
    subject_key: str | int,
    purpose: str,
    raw_email_code: str,
    email_preverified: bool = False,
) -> dict:
    """Verify a signed OTP challenge token when in-memory OtpStore lives on another serverless instance."""
    try:
        payload = jwt.decode(otp_token, settings.secret_key, algorithms=["HS256"])
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=400, detail="Verification code expired or invalid. Request a new code.") from exc
    if payload.get("kind") != "otp_challenge" or str(payload.get("sub")) != str(subject_key) or payload.get("purpose") != purpose:
        raise HTTPException(status_code=400, detail="Verification code does not match this account. Request a new code.")
    if not email_preverified:
        email_code = re.sub(r"\D", "", (raw_email_code or "").strip())
        expected_hash = str(payload.get("code_hash") or "")
        actual_hash = OtpStore._hash(subject_key, purpose, email_code)
        if not expected_hash or not hmac.compare_digest(expected_hash, actual_hash):
            raise HTTPException(status_code=400, detail="Incorrect email verification code.")
    meta = payload.get("meta")
    return dict(meta) if isinstance(meta, dict) else {}


otp_store = OtpStore()
