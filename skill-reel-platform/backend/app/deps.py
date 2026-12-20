from collections.abc import Callable
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .database import get_db
from .models import AuthSession, User
from .security import as_utc, decode_access_token

bearer_scheme = HTTPBearer(auto_error=False)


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

    user = db.get(User, user_id)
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

    if token_version != user.token_version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired after a security update. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if jti:
        session = db.get(AuthSession, jti)
        if session is None or session.user_id != user.id or session.revoked_at is not None:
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
                session.last_seen_at = now
                db.commit()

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
