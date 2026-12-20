"""24-hour soft-deletion recovery window and permanent database purge for SkillPulse accounts."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import (
    Certification,
    Conversation,
    Message,
    Reel,
    SecurityAuditLog,
    SeekerProfile,
    ShowcaseVideo,
    User,
)
from ..security import as_utc

DELETE_GRACE_HOURS = 24


def deletion_deadline(now: datetime | None = None) -> datetime:
    base = now or datetime.now(timezone.utc)
    return base + timedelta(hours=DELETE_GRACE_HOURS)


def is_pending_deletion(user: User, now: datetime | None = None) -> bool:
    sched = as_utc(user.scheduled_delete_at)
    if sched is None:
        return False
    return sched > (now or datetime.now(timezone.utc))


def remaining_recovery_text(scheduled_at: datetime | None, now: datetime | None = None) -> str:
    sched = as_utc(scheduled_at)
    if sched is None:
        return "0 minutes"
    seconds = max(0, int((sched - (now or datetime.now(timezone.utc))).total_seconds()))
    hours, rem = divmod(seconds, 3600)
    minutes = max(1 if seconds > 0 else 0, rem // 60)
    if hours > 0:
        return f"{hours}h {minutes}m"
    return f"{minutes}m"


def _resolve_upload_file(url: str) -> Path | None:
    cleaned = (url or "").strip()
    if not cleaned.startswith("/uploads/"):
        return None
    rel = cleaned.removeprefix("/uploads/").lstrip("/")
    if not rel:
        return None
    root = settings.upload_path
    target = (root / rel).resolve()
    try:
        target.relative_to(root)
    except ValueError:
        return None
    return target


def _collect_user_upload_files(db: Session, user: User) -> list[Path]:
    urls: list[str] = [user.avatar_url, user.cover_url]

    seeker = db.get(SeekerProfile, user.id)
    if seeker is not None:
        urls.append(seeker.resume_url)

    for url in db.scalars(select(Certification.file_url).where(Certification.seeker_id == user.id)).all():
        urls.append(url)
    for url in db.scalars(select(ShowcaseVideo.video_url).where(ShowcaseVideo.seeker_id == user.id)).all():
        urls.append(url)
    for url in db.scalars(select(Reel.video_url).where(Reel.author_id == user.id)).all():
        urls.append(url)

    convo_ids = list(
        db.scalars(
            select(Conversation.id).where(
                or_(Conversation.user_a_id == user.id, Conversation.user_b_id == user.id)
            )
        ).all()
    )
    if convo_ids:
        for url in db.scalars(
            select(Message.attachment_url).where(
                or_(Message.sender_id == user.id, Message.conversation_id.in_(convo_ids))
            )
        ).all():
            urls.append(url)

    paths: list[Path] = []
    seen: set[Path] = set()
    for url in urls:
        resolved = _resolve_upload_file(url)
        if resolved is not None and resolved not in seen:
            seen.add(resolved)
            paths.append(resolved)
    return paths


def purge_user_completely(db: Session, user: User) -> None:
    """Permanently delete a user profile, all child rows, and uploaded local files from SkillPulse."""
    files_to_remove = _collect_user_upload_files(db, user)

    # Remove personal security audit rows explicitly (their FK uses ON DELETE SET NULL).
    db.execute(delete(SecurityAuditLog).where(SecurityAuditLog.user_id == user.id))
    db.delete(user)
    db.flush()

    for path in files_to_remove:
        try:
            if path.is_file():
                path.unlink()
        except OSError:
            pass


def purge_expired_deleted_accounts(db: Session, now: datetime | None = None) -> int:
    """Permanently delete all accounts whose 24-hour recovery window has expired."""
    cutoff = now or datetime.now(timezone.utc)
    expired = list(
        db.scalars(
            select(User).where(User.scheduled_delete_at.is_not(None), User.scheduled_delete_at <= cutoff)
        ).all()
    )
    if not expired:
        return 0
    for user in expired:
        purge_user_completely(db, user)
    db.commit()
    return len(expired)
