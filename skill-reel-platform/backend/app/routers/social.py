from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import Follow, ProfileRating, ProviderProfile, User, UserSetting
from ..schemas import RateProfileRequest
from ..serializers import follow_counts, iso, public_profile_out, rating_summary
from ..services.realtime import hub

router = APIRouter(prefix="/api/social", tags=["Follow & Public Profiles"])


def _user_or_404(db: Session, user_id: int) -> User:
    user = db.get(User, user_id)
    if user is None or user.scheduled_delete_at is not None:
        raise HTTPException(status_code=404, detail="Profile not found.")
    return user


def _connection_summary(db: Session, person: User, viewer_id: int) -> dict:
    provider = db.get(ProviderProfile, person.id) if person.role == "job_provider" else None
    counts = follow_counts(db, person.id, viewer_id)
    return {
        "id": person.id,
        "name": person.name,
        "role": person.role,
        "headline": person.headline,
        "avatar_url": person.avatar_url,
        "company_name": provider.company_name if provider else "",
        "is_verified": bool(provider and provider.is_verified),
        "is_following": counts["is_following"],
        "follow_status": counts["follow_status"],
        "follows_you": counts["follows_you"],
        "is_mutual": counts["is_mutual"],
        "followers_count": counts["followers_count"],
        "following_count": counts["following_count"],
    }


@router.post("/follow/{user_id}")
def toggle_follow(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Toggle following another user and update both followers and following counts immediately."""
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot follow your own account.")
    target = _user_or_404(db, user_id)
    existing = db.scalars(
        select(Follow).where(Follow.follower_id == current_user.id, Follow.following_id == target.id)
    ).first()
    if existing is not None:
        db.delete(existing)
        follow_status = "none"
        is_following = False
    else:
        db.add(Follow(follower_id=current_user.id, following_id=target.id, status="accepted"))
        follow_status = "accepted"
        is_following = True
    db.commit()
    profile = public_profile_out(db, target, current_user.id)
    my_counts = follow_counts(db, current_user.id, None)
    hub.broadcast(
        {
            "type": "follow.update",
            "user_id": target.id,
            "follower_id": current_user.id,
            "following": is_following,
            "follow_status": follow_status,
            "followers_count": profile["followers_count"],
            "following_count": my_counts["following_count"],
        },
        [target.id, current_user.id],
    )
    return {
        "user_id": target.id,
        "following": is_following,
        "follow_status": follow_status,
        "requested": False,
        "follows_you": profile["follows_you"],
        "is_mutual": profile["is_mutual"],
        "followers_count": profile["followers_count"],
        "following_count": profile["following_count"],
        "viewer_following_count": my_counts["following_count"],
        "viewer_followers_count": my_counts["followers_count"],
    }


@router.get("/follow-requests")
def list_follow_requests(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    incoming_rows = list(
        db.scalars(
            select(Follow)
            .where(Follow.following_id == current_user.id, Follow.status == "pending")
            .order_by(Follow.created_at.desc(), Follow.id.desc())
        ).all()
    )
    outgoing_rows = list(
        db.scalars(
            select(Follow)
            .where(Follow.follower_id == current_user.id, Follow.status == "pending")
            .order_by(Follow.created_at.desc(), Follow.id.desc())
        ).all()
    )
    incoming = []
    for row in incoming_rows:
        requester = db.get(User, row.follower_id)
        if requester is None or requester.scheduled_delete_at is not None:
            continue
        summary = _connection_summary(db, requester, current_user.id)
        incoming.append(
            {
                "id": row.id,
                "user": summary,
                "created_at": iso(row.created_at),
            }
        )
    outgoing = []
    for row in outgoing_rows:
        target = db.get(User, row.following_id)
        if target is None or target.scheduled_delete_at is not None:
            continue
        summary = _connection_summary(db, target, current_user.id)
        outgoing.append(
            {
                "id": row.id,
                "user": summary,
                "created_at": iso(row.created_at),
            }
        )
    return {"incoming": incoming, "outgoing": outgoing, "incoming_count": len(incoming)}


@router.post("/follow-requests/{request_id}/accept")
def accept_follow_request(
    request_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.get(Follow, request_id)
    if row is None or row.following_id != current_user.id:
        raise HTTPException(status_code=404, detail="Follow request not found.")
    requester = _user_or_404(db, row.follower_id)
    row.status = "accepted"
    db.commit()
    requester_profile = public_profile_out(db, requester, current_user.id)
    my_counts = follow_counts(db, current_user.id, None)
    hub.broadcast(
        {
            "type": "follow.accepted",
            "request_id": row.id,
            "user_id": current_user.id,
            "follower_id": requester.id,
            "following": True,
            "follow_status": "accepted",
            "followers_count": my_counts["followers_count"],
        },
        [requester.id, current_user.id],
    )
    return {
        "accepted": True,
        "request_id": row.id,
        "requester_id": requester.id,
        "follow_status": "accepted",
        "followers_count": my_counts["followers_count"],
        "following_count": my_counts["following_count"],
        "requester_followers_count": requester_profile["followers_count"],
        "is_mutual": requester_profile["is_mutual"],
    }


@router.post("/follow-requests/{request_id}/decline")
def decline_follow_request(
    request_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.get(Follow, request_id)
    if row is None or row.following_id != current_user.id:
        raise HTTPException(status_code=404, detail="Follow request not found.")
    requester_id = row.follower_id
    db.delete(row)
    db.commit()
    hub.broadcast(
        {
            "type": "follow.declined",
            "request_id": request_id,
            "user_id": current_user.id,
            "follower_id": requester_id,
        },
        [requester_id, current_user.id],
    )
    return {"declined": True, "request_id": request_id}


@router.get("/profiles/{user_id}/connections")
def list_profile_connections(
    user_id: int,
    kind: str = Query(default="followers", pattern="^(followers|following)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target = _user_or_404(db, user_id)
    counts = follow_counts(db, target.id, current_user.id)
    is_self = target.id == current_user.id
    if not is_self and not counts["is_mutual"]:
        return {
            "user_id": target.id,
            "kind": kind,
            "allowed": False,
            "reason": "mutual_follow_required",
            "message": "Followers and Following lists can only be viewed when both users follow each other.",
            "followers_count": counts["followers_count"],
            "following_count": counts["following_count"],
            "items": [],
        }

    if kind == "followers":
        rows = list(
            db.scalars(
                select(Follow)
                .where(Follow.following_id == target.id, Follow.status == "accepted")
                .order_by(Follow.created_at.desc())
            ).all()
        )
        member_ids = [row.follower_id for row in rows]
    else:
        rows = list(
            db.scalars(
                select(Follow)
                .where(Follow.follower_id == target.id, Follow.status == "accepted")
                .order_by(Follow.created_at.desc())
            ).all()
        )
        member_ids = [row.following_id for row in rows]

    items = []
    for member_id in member_ids:
        member = db.get(User, member_id)
        if member is None or member.scheduled_delete_at is not None:
            continue
        items.append(_connection_summary(db, member, current_user.id))

    return {
        "user_id": target.id,
        "kind": kind,
        "allowed": True,
        "followers_count": counts["followers_count"],
        "following_count": counts["following_count"],
        "items": items,
    }


@router.get("/profiles/{user_id}")
def public_profile(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target = _user_or_404(db, user_id)
    if target.id != current_user.id:
        settings = db.get(UserSetting, target.id)
        if settings is not None and not settings.profile_visible:
            following = db.scalars(
                select(Follow).where(Follow.follower_id == current_user.id, Follow.following_id == target.id)
            ).first()
            if following is None:
                raise HTTPException(status_code=404, detail="This profile is not visible.")
    return public_profile_out(db, target, current_user.id)


@router.post("/profiles/{user_id}/rate")
def rate_profile(
    user_id: int,
    payload: RateProfileRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot rate your own profile.")
    target = _user_or_404(db, user_id)
    existing = db.scalars(
        select(ProfileRating).where(
            ProfileRating.rater_id == current_user.id,
            ProfileRating.target_user_id == target.id,
        )
    ).first()
    if existing is None:
        db.add(
            ProfileRating(
                rater_id=current_user.id,
                target_user_id=target.id,
                stars=payload.stars,
                note=payload.note.strip(),
            )
        )
    else:
        existing.stars = payload.stars
        if payload.note.strip():
            existing.note = payload.note.strip()
    db.commit()
    summary = rating_summary(db, target.id, current_user.id)
    hub.broadcast(
        {
            "type": "rating.update",
            "user_id": target.id,
            "rating_avg": summary["rating_avg"],
            "rating_count": summary["rating_count"],
        },
        [target.id, current_user.id],
    )
    return {"user_id": target.id, **summary}
