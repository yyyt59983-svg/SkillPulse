"""Persistent Vercel Blob + local disk storage for avatars, covers, certificates, resumes and reels."""

import mimetypes
import re
import secrets
from pathlib import Path

from fastapi import UploadFile
import httpx

from ..config import settings


def _safe_stem(filename: str) -> str:
    stem = Path(filename or "file").stem
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip("-.")
    return (cleaned or "file")[:64]


async def read_upload(file: UploadFile, allowed_extensions: set[str], label: str = "file") -> tuple[bytes, str]:
    filename = file.filename or f"{label}.bin"
    suffix = Path(filename).suffix.lower()
    if suffix not in allowed_extensions:
        allowed = ", ".join(sorted(allowed_extensions))
        raise ValueError(f"Unsupported {label} format. Allowed types: {allowed}.")
    data = await file.read()
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise ValueError(f"{label.capitalize()} is larger than {settings.max_upload_mb} MB.")
    if not data:
        raise ValueError(f"The uploaded {label} is empty.")
    return data, filename


def _upload_to_vercel_blob(subdir: str, target_name: str, data: bytes) -> str | None:
    token = settings.blob_read_write_token.strip()
    if not token:
        return None
    content_type = mimetypes.guess_type(target_name)[0] or "application/octet-stream"
    pathname = f"skillpulse/{subdir}/{target_name}"
    try:
        with httpx.Client(timeout=30.0) as client:
            resp = client.put(
                f"https://blob.vercel-storage.com/{pathname}",
                headers={
                    "Authorization": f"Bearer {token}",
                    "x-api-version": "7",
                    "x-content-type": content_type,
                    "x-add-random-suffix": "1",
                },
                content=data,
            )
            if 200 <= resp.status_code < 300:
                payload = resp.json()
                url = str(payload.get("url") or "").strip()
                if url:
                    return url
    except Exception:
        return None
    return None


def save_bytes(subdir: str, filename: str, data: bytes) -> tuple[str, Path]:
    """Save bytes to Vercel Blob (when configured) or local uploads/<subdir>, returning (public_url, path)."""
    suffix = Path(filename).suffix.lower()
    target_name = f"{_safe_stem(filename)}-{secrets.token_hex(5)}{suffix}"
    blob_url = _upload_to_vercel_blob(subdir, target_name, data)
    target = settings.upload_path / subdir / target_name
    if blob_url:
        return blob_url, target
    folder = settings.upload_path / subdir
    folder.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    public_url = f"/uploads/{subdir}/{target_name}"
    return public_url, target
