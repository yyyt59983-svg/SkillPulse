from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, WebSocket, WebSocketDisconnect
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..config import settings
from ..database import SessionLocal, get_db
from ..deps import get_current_user, verify_token_session
from ..models import Conversation, Message, User
from ..schemas import ConversationCreateRequest
from ..serializers import conversation_out, conversation_peer_id, message_out
from ..services.realtime import hub
from ..services.storage import _safe_stem, save_bytes

router = APIRouter(prefix="/api/messages", tags=["Messaging"])
ws_router = APIRouter(tags=["Realtime"])

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}
VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov", ".m4v", ".mkv", ".avi"}
PDF_EXTENSIONS = {".pdf"}
DOC_EXTENSIONS = {".doc", ".docx", ".odt", ".rtf"}
TEXT_EXTENSIONS = {".txt", ".md", ".csv", ".json", ".log"}
ARCHIVE_EXTENSIONS = {".zip", ".rar", ".7z", ".tar", ".gz"}
AUDIO_EXTENSIONS = {".mp3", ".wav", ".ogg", ".m4a", ".aac"}


def _attachment_type(filename: str) -> str:
    suffix = Path(filename).suffix.lower()
    if suffix in IMAGE_EXTENSIONS:
        return "image"
    if suffix in VIDEO_EXTENSIONS:
        return "video"
    if suffix in PDF_EXTENSIONS:
        return "pdf"
    if suffix in DOC_EXTENSIONS:
        return "document"
    if suffix in TEXT_EXTENSIONS:
        return "text"
    if suffix in ARCHIVE_EXTENSIONS:
        return "archive"
    if suffix in AUDIO_EXTENSIONS:
        return "audio"
    return "file"


def _conversation_or_404(db: Session, conversation_id: int, user_id: int) -> Conversation:
    conversation = db.get(Conversation, conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    if user_id not in (conversation.user_a_id, conversation.user_b_id):
        raise HTTPException(status_code=403, detail="You are not part of this conversation.")
    return conversation


def _user_or_404(db: Session, user_id: int) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="Profile not found.")
    return user


@router.get("/unread-count")
def unread_count(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conversation_ids = select(Conversation.id).where(
        (Conversation.user_a_id == current_user.id) | (Conversation.user_b_id == current_user.id)
    )
    unread = db.scalar(
        select(func.count(Message.id)).where(
            Message.conversation_id.in_(conversation_ids),
            Message.sender_id != current_user.id,
            Message.read_at.is_(None),
        )
    ) or 0
    return {"unread": int(unread)}


@router.get("/conversations")
def list_conversations(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = list(
        db.scalars(
            select(Conversation)
            .where((Conversation.user_a_id == current_user.id) | (Conversation.user_b_id == current_user.id))
            .order_by(Conversation.updated_at.desc(), Conversation.id.desc())
        ).all()
    )
    items = [conversation_out(db, row, current_user.id) for row in rows]
    return {
        "items": items,
        "total": len(items),
        "unread_total": sum(item["unread_count"] for item in items),
    }


@router.post("/conversations", status_code=201)
def open_conversation(
    payload: ConversationCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.user_id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot message your own account.")
    _user_or_404(db, payload.user_id)
    low, high = sorted((current_user.id, payload.user_id))
    conversation = db.scalars(
        select(Conversation).where(Conversation.user_a_id == low, Conversation.user_b_id == high)
    ).first()
    if conversation is None:
        conversation = Conversation(user_a_id=low, user_b_id=high)
        db.add(conversation)
        db.commit()
        db.refresh(conversation)
    return conversation_out(db, conversation, current_user.id)


@router.get("/conversations/{conversation_id}/messages")
def list_messages(
    conversation_id: int,
    after_id: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=300),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conversation = _conversation_or_404(db, conversation_id, current_user.id)
    query = select(Message).where(Message.conversation_id == conversation.id)
    if after_id:
        query = query.where(Message.id > after_id)
    rows = list(db.scalars(query.order_by(Message.id.asc()).limit(limit)).all())
    now = datetime.now(timezone.utc)
    changed = db.execute(
        update(Message)
        .where(
            Message.conversation_id == conversation.id,
            Message.sender_id != current_user.id,
            Message.read_at.is_(None),
        )
        .values(read_at=now)
    ).rowcount or 0
    if changed:
        db.commit()
        peer_id = conversation_peer_id(conversation, current_user.id)
        hub.broadcast(
            {"type": "message.read", "conversation_id": conversation.id, "reader_id": current_user.id},
            [current_user.id, peer_id],
        )
    db.refresh(conversation)
    return {
        "items": [message_out(row) for row in rows],
        "conversation": conversation_out(db, conversation, current_user.id),
        "has_more": False,
    }


@router.post("/conversations/{conversation_id}/messages", status_code=201)
async def send_message(
    conversation_id: int,
    body: str = Form(default=""),
    file: UploadFile | None = File(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conversation = _conversation_or_404(db, conversation_id, current_user.id)
    text = body.strip()
    if len(text) > 4000:
        raise HTTPException(status_code=422, detail="Message text is longer than 4000 characters.")
    attachment_url = ""
    attachment_name = ""
    attachment_type = ""
    attachment_size = 0
    if file is not None and file.filename:
        data = await file.read()
        if len(data) > settings.max_upload_mb * 1024 * 1024:
            raise HTTPException(status_code=400, detail=f"File is larger than {settings.max_upload_mb} MB.")
        if not data:
            raise HTTPException(status_code=400, detail="The attached file is empty.")
        attachment_name = Path(file.filename).name[:250]
        attachment_type = _attachment_type(attachment_name)
        # Keep the original suffix only when it is short and safe; save_bytes builds the target name.
        suffix = Path(attachment_name).suffix.lower()
        safe_suffix = suffix if suffix and len(suffix) <= 10 else ".bin"
        attachment_url, _ = save_bytes("messages", _safe_stem(attachment_name) + safe_suffix, data)
        attachment_size = len(data)
    if not text and not attachment_url:
        raise HTTPException(status_code=422, detail="Type a message or attach a file.")
    message = Message(
        conversation_id=conversation.id,
        sender_id=current_user.id,
        body=text,
        attachment_url=attachment_url,
        attachment_name=attachment_name,
        attachment_type=attachment_type,
        attachment_size=attachment_size,
    )
    conversation.updated_at = datetime.now(timezone.utc)
    db.add(message)
    db.commit()
    db.refresh(message)
    peer_id = conversation_peer_id(conversation, current_user.id)
    event = {
        "type": "message.new",
        "conversation_id": conversation.id,
        "message": message_out(message),
        "sender_id": current_user.id,
        "peer_id": peer_id,
    }
    hub.broadcast(event, [current_user.id, peer_id])
    return message_out(message)


@router.post("/conversations/{conversation_id}/read")
def mark_read(
    conversation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conversation = _conversation_or_404(db, conversation_id, current_user.id)
    now = datetime.now(timezone.utc)
    changed = db.execute(
        update(Message)
        .where(
            Message.conversation_id == conversation.id,
            Message.sender_id != current_user.id,
            Message.read_at.is_(None),
        )
        .values(read_at=now)
    ).rowcount or 0
    db.commit()
    if changed:
        peer_id = conversation_peer_id(conversation, current_user.id)
        hub.broadcast(
            {"type": "message.read", "conversation_id": conversation.id, "reader_id": current_user.id},
            [current_user.id, peer_id],
        )
    return {"read": True, "conversation_id": conversation.id}


@router.delete("/{message_id}")
def delete_message(
    message_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    message = db.get(Message, message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="Message not found.")
    conversation = _conversation_or_404(db, message.conversation_id, current_user.id)
    if message.sender_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only delete messages you sent.")
    conv_id = message.conversation_id
    peer_id = conversation_peer_id(conversation, current_user.id)
    db.delete(message)
    conversation.updated_at = datetime.now(timezone.utc)
    db.commit()
    hub.broadcast(
        {"type": "message.deleted", "conversation_id": conv_id, "message_id": message_id},
        [current_user.id, peer_id],
    )
    return {"deleted": True, "message_id": message_id, "conversation_id": conv_id}


@ws_router.websocket("/api/ws")
async def realtime_socket(websocket: WebSocket, token: str = Query(default="")):
    db = SessionLocal()
    try:
        user, _ = verify_token_session(db, token, touch=False)
        user_id = user.id
    except Exception:  # noqa: BLE001 - bad or revoked tokens are closed before accept
        await websocket.close(code=4401)
        return
    finally:
        db.close()
    await hub.connect(user_id, websocket)
    try:
        await websocket.send_json({"type": "connected", "user_id": user_id})
        while True:
            text = await websocket.receive_text()
            if text == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        hub.disconnect(user_id, websocket)
    except Exception:  # noqa: BLE001 - remove broken sockets
        hub.disconnect(user_id, websocket)
