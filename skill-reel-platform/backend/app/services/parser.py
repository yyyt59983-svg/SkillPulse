"""Resume text extraction for PDF, DOCX and plain text files."""

from io import BytesIO
from pathlib import Path

from docx import Document
from pypdf import PdfReader

ALLOWED_RESUME_EXTENSIONS = {".pdf", ".docx", ".txt", ".md"}


def extract_resume_text(filename: str, data: bytes) -> str:
    suffix = Path(filename or "").suffix.lower()
    if suffix not in ALLOWED_RESUME_EXTENSIONS:
        raise ValueError("Unsupported resume format. Upload a PDF, DOCX, TXT or MD file.")
    if not data:
        raise ValueError("The uploaded resume file is empty.")
    try:
        if suffix == ".pdf":
            reader = PdfReader(BytesIO(data))
            text = "\n".join((page.extract_text() or "") for page in reader.pages)
        elif suffix == ".docx":
            document = Document(BytesIO(data))
            parts = [paragraph.text for paragraph in document.paragraphs]
            for table in document.tables:
                for row in table.rows:
                    parts.extend(cell.text for cell in row.cells)
            text = "\n".join(parts)
        else:
            text = data.decode("utf-8", errors="ignore")
    except Exception as exc:  # noqa: BLE001
        raise ValueError(f"Could not read the resume file: {exc}") from exc
    cleaned = "\n".join(line.strip() for line in text.splitlines() if line.strip())
    if not cleaned:
        raise ValueError("No readable text was found in the resume file.")
    return cleaned


def resume_snippet(text: str, limit: int = 420) -> str:
    compact = " ".join(text.split())
    return compact if len(compact) <= limit else compact[: limit - 1].rstrip() + "…"
