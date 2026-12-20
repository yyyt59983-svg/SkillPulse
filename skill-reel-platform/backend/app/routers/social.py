from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import Follow, ProfileRating, User, UserSetting
from ..schemas import RateProfileRequest
from ..serializers import public_profile_out, rating_summary
from ..services.realtime import hub

router = APIRouter(prefix="/api/social", tags=["Follow & Public Profiles"])


def _user_or_404(db: Session, user_id: int) -> User:
    user = db.get(User, user_id)
    if user is None or user.scheduled_delete_at is not None:
        raise HTTPException(status_code=404, detail="Profile not found.")
    return user


@router.post("/follow/{user_id}")
def toggle_follow(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot follow your own account.")
    target = _user_or_404(db, user_id)
    existing = db.scalars(
        select(Follow).where(Follow.follower_id == current_user.id, Follow.following_id == target.id)
    ).first()
    if existing is not None:
        db.delete(existing)
        following = False
    else:
        db.add(Follow(follower_id=current_user.id, following_id=target.id))
        following = True
    db.commit()
    profile = public_profile_out(db, target, current_user.id)
    hub.broadcast(
        {
            "type": "follow.update",
            "user_id": target.id,
            "follower_id": current_user.id,
            "following": following,
            "followers_count": profile["followers_count"],
        },
        [target.id, current_user.id],
    )
    return {
        "user_id": target.id,
        "following": following,
        "followers_count": profile["followers_count"],
        "following_count": profile["following_count"],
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
