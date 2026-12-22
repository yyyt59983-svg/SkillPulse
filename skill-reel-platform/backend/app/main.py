import os
from pathlib import Path
from contextlib import asynccontextmanager
import sys

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .config import IS_VERCEL, settings
from .database import SessionLocal, engine, init_db
from .middleware import SecurityLayerMiddleware
from .routers import ai, auth, certifications, directory, jobs, messages, profile, reels, settings as settings_router, social
from .services import taxonomy
from .services.account_lifecycle import purge_expired_deleted_accounts
from .services.matcher import WEIGHTS
from .services.notify import email_configured, sms_configured
from .services.realtime import hub

settings.upload_path.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(_: FastAPI):
    import asyncio
    from contextlib import suppress
    import time

    for attempt in range(5):
        try:
            init_db()
            break
        except Exception:  # noqa: BLE001
            if attempt == 4:
                raise
            time.sleep(min(4.0, 0.5 * (attempt + 1)))

    try:
        with SessionLocal() as db:
            purge_expired_deleted_accounts(db)
    except Exception:  # noqa: BLE001
        pass
    hub.set_loop(asyncio.get_running_loop())

    async def _purge_loop() -> None:
        while True:
            await asyncio.sleep(60)
            try:
                with SessionLocal() as db:
                    purge_expired_deleted_accounts(db)
            except Exception:  # noqa: BLE001
                pass

    purge_task = None if IS_VERCEL else asyncio.create_task(_purge_loop())
    try:
        yield
    finally:
        if purge_task is not None:
            purge_task.cancel()
            with suppress(asyncio.CancelledError):
                await purge_task


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description=(
        "Dual-portal career reels and closed-loop AI skill-gap platform. "
        "Strict RBAC: the AI Resume & Skill Gap Engine is available to job seekers only."
    ),
    lifespan=lifespan,
)

app.add_middleware(SecurityLayerMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=str(settings.upload_path)), name="uploads")

app.include_router(auth.router)
app.include_router(profile.router)
app.include_router(jobs.router)
app.include_router(reels.router)
app.include_router(ai.router)
app.include_router(certifications.router)
app.include_router(certifications.public_router)
app.include_router(directory.router)
app.include_router(social.router)
app.include_router(messages.router)
app.include_router(messages.ws_router)
app.include_router(settings_router.router)


@app.get("/api/health", tags=["Meta"])
def health():
    return {
        "status": "ok",
        "database": engine.dialect.name,
        "vector_mode": "pgvector" if settings.is_postgres else "sqlite-json-fallback",
        "embedding_mode": "remote-with-local-fallback" if settings.embedding_api_url else "local-hash-tfidf",
        "embedding_dim": settings.embedding_dim,
        "otp_email_configured": email_configured(),
        "otp_sms_configured": sms_configured(),
        "firebase_configured": settings.firebase_enabled,
    }


@app.get("/api/meta", tags=["Meta"])
def meta():
    return {
        "app_name": "SkillPulse",
        "domains": taxonomy.domains(),
        "skills": [{"name": item["name"], "domain": item["domain"]} for item in taxonomy.skill_catalog()],
        "rejection_tags": taxonomy.rejection_tags(),
        "application_statuses": ["quick_applied", "shortlisted", "interview", "offer", "rejected"],
        "certificate_statuses": ["self_declared", "pending_review", "verified"],
        "weights": WEIGHTS,
        "firebase": settings.firebase_public_config,
        "formula": "50% Hard Skills + 25% Vector Fit + 15% Verified Credentials + 10% Rejection-Loop Adjustment",
        "demo_accounts": [],
    }


def _resolve_frontend_dist() -> Path | None:
    """Return built React dist directory when running as desktop EXE / standalone server."""
    candidates: list[Path] = []
    env_dir = os.environ.get("SKILLPULSE_FRONTEND_DIST", "").strip()
    if env_dir:
        candidates.append(Path(env_dir))
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        candidates.append(Path(meipass) / "frontend_dist")
    for candidate in candidates:
        resolved = candidate.resolve()
        if (resolved / "index.html").is_file():
            return resolved
    return None


_FRONTEND_DIST = _resolve_frontend_dist()
if _FRONTEND_DIST is not None:
    assets_dir = _FRONTEND_DIST / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

    @app.get("/", include_in_schema=False)
    def spa_index():
        return FileResponse(_FRONTEND_DIST / "index.html")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa_fallback(full_path: str):
        if full_path.startswith(("api/", "uploads/", "docs", "openapi.json", "redoc")):
            raise HTTPException(status_code=404, detail="Not found.")
        candidate = (_FRONTEND_DIST / full_path).resolve()
        if candidate.is_file() and candidate.is_relative_to(_FRONTEND_DIST):
            return FileResponse(candidate)
        return FileResponse(_FRONTEND_DIST / "index.html")
else:

    @app.get("/", tags=["Meta"])
    def root():
        return {
            "name": settings.app_name,
            "version": "1.0.0",
            "docs": "/docs",
            "health": "/api/health",
            "meta": "/api/meta",
        }
