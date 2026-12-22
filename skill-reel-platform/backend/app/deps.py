from collections.abc import Callable
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .config import IS_VERCEL, settings
from .database import get_db
from .models import AuthSession, ProviderProfile, SeekerProfile, User
from .security import as_utc, decode_access_token, hash_password

bearer_scheme = HTTPBearer(auto_error=False)


def _materialize_ephemeral_vercel_user(db: Session, payload: dict) -> User | None:
    """Recreate an authenticated user on cold Vercel /tmp SQLite containers using signed JWT claims."""
    if not (IS_VERCEL and not settings.is_postgres):
        return None
    email = str(payload.get("email") or "").strip().lower()
    if not email:
        return None
    existing = db.scalars(select(User).where(User.email == email)).first()
    if existing is not None:
        return existing
    role = "job_provider" if str(payload.get("role")) == "job_provider" else "job_seeker"
    name = str(payload.get("name") or email.split("@", 1)[0]).strip() or "SkillPulse Member"
    try:
        wanted_id = int(payload.get("sub", "0"))
    except (TypeError, ValueError):
        wanted_id = 0
    user = User(
        id=wanted_id if wanted_id > 0 and db.get(User, wanted_id) is None else None,
        role=role,
        name=name,
        email=email,
        password_hash=hash_password("ephemeral-vercel-session"),
        token_version=int(payload.get("tv", 1) or 1),
    )
    try:
        db.add(user)
        db.flush()
        if role == "job_seeker":
            db.add(SeekerProfile(user_id=user.id, skills_json=[]))
        else:
            db.add(ProviderProfile(user_id=user.id, company_name=name))
        db.commit()
        db.refresh(user)
        return user
    except IntegrityError:
        db.rollback()
        existing = db.scalars(select(User).where(User.email == email)).first()
        if existing is not None:
            return existing
        fallback_user = User(
            role=role,
            name=name,
            email=email,
            password_hash=hash_password("ephemeral-vercel-session"),
            token_version=int(payload.get("tv", 1) or 1),
        )
        try:
            db.add(fallback_user)
            db.flush()
            if role == "job_seeker":
                db.add(SeekerProfile(user_id=fallback_user.id, skills_json=[]))
            else:
                db.add(ProviderProfile(user_id=fallback_user.id, company_name=name))
            db.commit()
            db.refresh(fallback_user)
            return fallback_user
        except IntegrityError:
            db.rollback()
            return db.scalars(select(User).where(User.email == email)).first()


def verify_token_session(db: Session, token: str, touch: bool = True) -> tuple[User, dict]:
    """Validate JWT signature, token_version, user lock state, and AuthSession revocation."""
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Sign in to continue.",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if not token:
        raise unauthorized
    try:
        payload = decode_access_token(token)
        user_id = int(payload.get("sub", "0"))
        token_version = int(payload.get("tv", 1))
        jti = str(payload.get("jti", ""))
    except (jwt.PyJWTError, ValueError, TypeError):
        raise unauthorized

    ephemeral_sqlite = IS_VERCEL and not settings.is_postgres
    user = db.get(User, user_id)
    if user is None and ephemeral_sqlite:
        user = _materialize_ephemeral_vercel_user(db, payload)
    if user is None:
        raise unauthorized

    now = datetime.now(timezone.utc)
    locked_until = as_utc(user.locked_until)
    if locked_until is not None and locked_until > now:
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail="Account is temporarily locked due to repeated failed sign-in attempts.",
        )

    if user.scheduled_delete_at is not None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This account is scheduled for deletion. Recover it from Sign In within 24 hours.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if (token_version < user.token_version) if ephemeral_sqlite else (token_version != user.token_version):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired after a security update. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if jti:
        session = db.get(AuthSession, jti)
        if session is None:
            if not ephemeral_sqlite:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="This session has been signed out. Please sign in again.",
                    headers={"WWW-Authenticate": "Bearer"},
                )
        else:
            if session.user_id != user.id or session.revoked_at is not None:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="This session has been signed out. Please sign in again.",
                    headers={"WWW-Authenticate": "Bearer"},
                )
            expires_at = as_utc(session.expires_at)
            if expires_at is not None and expires_at <= now:
                raise unauthorized
            if touch:
                last_seen = as_utc(session.last_seen_at)
                if last_seen is None or (now - last_seen) >= timedelta(seconds=60):
                    try:
                        db.execute(
                            update(AuthSession)
                            .where(
                                AuthSession.jti == jti,
                                or_(
                                    AuthSession.last_seen_at.is_(None),
                                    AuthSession.last_seen_at <= now - timedelta(seconds=60),
                                ),
                            )
                            .values(last_seen_at=now)
                        )
                        db.commit()
                    except Exception:
                        db.rollback()

    return user, payload


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in to continue.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user, payload = verify_token_session(db, credentials.credentials, touch=True)
    request.state.auth_jti = str(payload.get("jti", ""))
    return user


def require_role(*roles: str) -> Callable[..., User]:
    """FastAPI dependency factory that enforces strict role isolation."""

    def dependency(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Access denied. This action requires role: {', '.join(roles)}. "
                    f"Your role is: {current_user.role}."
                ),
            )
        return current_user

    return dependency


seeker_only = require_role("job_seeker")
provider_only = require_role("job_provider")
