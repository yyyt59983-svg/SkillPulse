from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user, provider_only, seeker_only
from ..models import Application, Job, ProviderProfile, Reel, ReelInteraction, SeekerProfile, User, UserInterest
from ..schemas import CommentRequest
from ..serializers import application_out, community_posts_feed, iso, reel_out
from ..services import taxonomy
from ..services.feedback import snapshot_analysis
from ..services.matcher import compute_match
from ..services.realtime import hub
from ..services.storage import read_upload, save_bytes

router = APIRouter(prefix="/api/reels", tags=["Career Reels"])
VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov", ".m4v"}


def _reel_or_404(db: Session, reel_id: int) -> Reel:
    reel = db.get(Reel, reel_id)
    if reel is None:
        raise HTTPException(status_code=404, detail="Reel not found.")
    return reel


def _comments(db: Session, reel_id: int) -> list[dict]:
    rows = db.scalars(
        select(ReelInteraction)
        .where(ReelInteraction.reel_id == reel_id, ReelInteraction.comment_text.is_not(None))
        .order_by(ReelInteraction.created_at.asc(), ReelInteraction.id.asc())
    ).all()
    result = []
    for row in rows:
        commenter = db.get(User, row.user_id)
        result.append(
            {
                "id": row.id,
                "text": row.comment_text,
                "author_name": commenter.name if commenter else "SkillPulse member",
                "created_at": iso(row.created_at),
            }
        )
    return result


@router.get("")
def list_reels(
    domain: str = Query(default="", max_length=80),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = select(Reel).order_by(Reel.created_at.desc())
    if domain:
        query = query.where(Reel.domain_tag == domain)
    reels = list(db.scalars(query.limit(limit)).all())
    rows = [reel_out(db, reel, current_user) for reel in reels]
    if current_user.role == "job_seeker":
        interests = set(
            db.scalars(select(UserInterest.domain_tag).where(UserInterest.user_id == current_user.id)).all()
        )
        # Ranking happens at read time, so Fit % pills always reflect current certs and feedback.
        rows.sort(
            key=lambda row: (
                (row["match_score"] or 0.0)
                + (4.0 if row["domain_tag"] in interests else 0.0)
                + (1.0 if row["is_verified_recruiter"] else 0.0)
            ),
            reverse=True,
        )
    community = community_posts_feed(db, current_user, domain=domain, limit=max(limit, 40))
    db.commit()
    return {
        "items": rows,
        "community_items": community,
        "total": len(rows),
        "role_context": current_user.role,
    }


@router.post("", status_code=201)
async def create_reel(
    linked_job_id: int = Form(...),
    caption: str = Form(...),
    domain_tag: str = Form(default=""),
    video_url: str = Form(default=""),
    file: UploadFile | None = File(default=None),
    current_user: User = Depends(provider_only),
    db: Session = Depends(get_db),
):
    job = db.get(Job, linked_job_id)
    if job is None or job.provider_id != current_user.id:
        raise HTTPException(status_code=404, detail="Linked job not found for your company.")
    caption = caption.strip()
    if len(caption) < 4:
        raise HTTPException(status_code=422, detail="Add a caption with at least 4 characters.")
    public_url = video_url.strip()
    if file is not None:
        try:
            data, filename = await read_upload(file, VIDEO_EXTENSIONS, "video")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        public_url, _ = save_bytes("reels", filename, data)
    if not public_url:
        raise HTTPException(status_code=422, detail="Upload a short video file or provide a video URL.")
    reel = Reel(
        author_id=current_user.id,
        role_type="job_provider",
        linked_job_id=job.id,
        video_url=public_url,
        caption=caption,
        domain_tag=(domain_tag.strip() or job.domain_tag),
    )
    db.add(reel)
    db.commit()
    db.refresh(reel)
    hub.broadcast({"type": "reel.new", "reel_id": reel.id, "author_id": current_user.id})
    return reel_out(db, reel, current_user)


@router.delete("/{reel_id}")
def delete_reel(
    reel_id: int,
    current_user: User = Depends(provider_only),
    db: Session = Depends(get_db),
):
    reel = _reel_or_404(db, reel_id)
    if reel.author_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only delete reels from your own company.")
    for row in db.scalars(select(ReelInteraction).where(ReelInteraction.reel_id == reel.id)).all():
        db.delete(row)
    for application in db.scalars(select(Application).where(Application.source_reel_id == reel.id)).all():
        application.source_reel_id = None
    db.delete(reel)
    db.commit()
    hub.broadcast({"type": "reel.delete", "reel_id": reel_id})
    return {"deleted": True, "reel_id": reel_id}


@router.post("/{reel_id}/like")
def toggle_like(
    reel_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    reel = _reel_or_404(db, reel_id)
    rows = list(
        db.scalars(
            select(ReelInteraction).where(
                ReelInteraction.user_id == current_user.id, ReelInteraction.reel_id == reel.id
            )
        ).all()
    )
    was_liked = any(row.liked for row in rows)
    if was_liked:
        for row in rows:
            row.liked = False
        reel.likes_count = max(0, reel.likes_count - 1)
    else:
        if rows:
            rows[0].liked = True
        else:
            db.add(ReelInteraction(user_id=current_user.id, reel_id=reel.id, liked=True))
        reel.likes_count += 1
    db.commit()
    hub.broadcast({"type": "reel.update", "reel_id": reel.id, "likes_count": reel.likes_count})
    return {"reel_id": reel.id, "liked": not was_liked, "likes_count": reel.likes_count}


@router.post("/{reel_id}/interest")
def toggle_interest(
    reel_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    reel = _reel_or_404(db, reel_id)
    rows = list(
        db.scalars(
            select(ReelInteraction).where(
                ReelInteraction.user_id == current_user.id, ReelInteraction.reel_id == reel.id
            )
        ).all()
    )
    was_saved = any(row.saved_interest for row in rows)
    if was_saved:
        for row in rows:
            row.saved_interest = False
    else:
        if rows:
            rows[0].saved_interest = True
        else:
            db.add(ReelInteraction(user_id=current_user.id, reel_id=reel.id, saved_interest=True))
    db.commit()
    return {"reel_id": reel.id, "saved_interest": not was_saved}


@router.post("/{reel_id}/comments", status_code=201)
def add_comment(
    reel_id: int,
    payload: CommentRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    reel = _reel_or_404(db, reel_id)
    text = payload.text.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Comment cannot be empty.")
    row = ReelInteraction(
        user_id=current_user.id,
        reel_id=reel.id,
        liked=False,
        saved_interest=False,
        comment_text=text,
    )
    db.add(row)
    db.commit()
    comments = _comments(db, reel.id)
    hub.broadcast({"type": "reel.update", "reel_id": reel.id, "comments_count": len(comments)})
    return {"reel_id": reel.id, "comments": comments, "comments_count": len(comments)}


@router.post("/{reel_id}/share")
def share_reel(
    reel_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    reel = _reel_or_404(db, reel_id)
    reel.shares_count += 1
    db.commit()
    return {"reel_id": reel.id, "shares_count": reel.shares_count, "share_path": f"/reels/{reel.id}"}


@router.post("/{reel_id}/view")
def register_view(
    reel_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    reel = _reel_or_404(db, reel_id)
    reel.views_count += 1
    db.commit()
    hub.broadcast({"type": "reel.update", "reel_id": reel.id, "views_count": reel.views_count})
    return {"reel_id": reel.id, "views_count": reel.views_count}


@router.post("/{reel_id}/apply")
def quick_apply(
    reel_id: int,
    current_user: User = Depends(seeker_only),
    db: Session = Depends(get_db),
):
    reel = _reel_or_404(db, reel_id)
    if reel.linked_job_id is None:
        raise HTTPException(status_code=400, detail="This reel is not linked to a job.")
    job = db.get(Job, reel.linked_job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="The linked job no longer exists.")
    if not job.is_active:
        raise HTTPException(status_code=400, detail="This role is no longer accepting applications.")
    existing = db.scalars(
        select(Application).where(Application.job_id == job.id, Application.seeker_id == current_user.id)
    ).first()
    if existing:
        return {"application": application_out(db, existing), "already_applied": True}
    breakdown = compute_match(db, current_user, job)
    application = Application(
        job_id=job.id,
        seeker_id=current_user.id,
        source_reel_id=reel.id,
        match_score=breakdown["total"],
        score_breakdown_json=breakdown,
        status="quick_applied",
    )
    db.add(application)
    db.flush()
    snapshot_analysis(db, current_user, job, "quick_apply")
    db.commit()
    db.refresh(application)
    return {"application": application_out(db, application), "already_applied": False}
