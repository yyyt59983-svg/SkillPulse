"""Safe local file storage for resumes, certificates and media uploads."""

import re
import secrets
from pathlib import Path

from fastapi import UploadFile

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


def save_bytes(subdir: str, filename: str, data: bytes) -> tuple[str, Path]:
    """Save bytes under uploads/<subdir> and return (public_url, path)."""
    folder = settings.upload_path / subdir
    folder.mkdir(parents=True, exist_ok=True)
    suffix = Path(filename).suffix.lower()
    target_name = f"{_safe_stem(filename)}-{secrets.token_hex(5)}{suffix}"
    target = folder / target_name
    target.write_bytes(data)
    public_url = f"/uploads/{subdir}/{target_name}"
    return public_url, target
