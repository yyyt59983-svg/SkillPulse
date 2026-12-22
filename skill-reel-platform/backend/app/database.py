from collections.abc import Generator
import threading

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from .config import IS_VERCEL, settings

_SCHEMA_ADVISORY_LOCK_ID = 72819401
_schema_lock = threading.Lock()
_schema_initialized = False


class Base(DeclarativeBase):
    pass


def _engine_kwargs(url: str) -> dict:
    if url.startswith("sqlite"):
        return {"connect_args": {"check_same_thread": False}}
    kwargs: dict = {
        "pool_pre_ping": True,
        "connect_args": {"connect_timeout": 10},
    }
    if IS_VERCEL:
        # Vercel serverless functions rely on Supabase's transaction pooler.
        kwargs["poolclass"] = NullPool
    else:
        # Container / Docker multi-worker traffic pool settings.
        kwargs["pool_size"] = 10
        kwargs["max_overflow"] = 20
        kwargs["pool_timeout"] = 30
        kwargs["pool_recycle"] = 1800
    return kwargs


engine = create_engine(settings.database_url, future=True, **_engine_kwargs(settings.database_url))

if settings.database_url.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False, class_=Session)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _schema_needs_migration() -> bool:
    """Fast read-only check so concurrent workers skip DDL once tables and columns exist."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    required_tables = {
        "users",
        "seeker_profiles",
        "provider_profiles",
        "user_interests",
        "jobs",
        "reels",
        "applications",
        "certifications",
        "follows",
        "auth_sessions",
        "user_settings",
    }
    if not required_tables.issubset(tables):
        return True
    user_cols = {col["name"] for col in inspector.get_columns("users")}
    expected_user_cols = {
        "cover_url",
        "token_version",
        "failed_login_attempts",
        "locked_until",
        "totp_secret",
        "totp_enabled",
        "delete_requested_at",
        "scheduled_delete_at",
    }
    if not expected_user_cols.issubset(user_cols):
        return True
    follow_cols = {col["name"] for col in inspector.get_columns("follows")}
    return "status" not in follow_cols


def _apply_schema_and_migrations() -> None:
    if settings.is_postgres:
        for stmt in (
            "CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public",
            "CREATE EXTENSION IF NOT EXISTS vector",
        ):
            try:
                with engine.begin() as conn:
                    conn.execute(text(stmt))
                break
            except Exception:
                continue
    Base.metadata.create_all(bind=engine)
    # Lightweight additive column migration for existing SQLite/Postgres databases.
    inspector = inspect(engine)
    if inspector.has_table("users"):
        user_cols = {col["name"] for col in inspector.get_columns("users")}
        migrations = [
            ("cover_url", "ALTER TABLE users ADD COLUMN IF NOT EXISTS cover_url TEXT NOT NULL DEFAULT ''" if settings.is_postgres else "ALTER TABLE users ADD COLUMN cover_url TEXT NOT NULL DEFAULT ''"),
            ("token_version", "ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1" if settings.is_postgres else "ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1"),
            ("failed_login_attempts", "ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0" if settings.is_postgres else "ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0"),
            ("locked_until", "ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP NULL" if settings.is_postgres else "ALTER TABLE users ADD COLUMN locked_until TIMESTAMP NULL"),
            ("totp_secret", "ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret VARCHAR(64) NOT NULL DEFAULT ''" if settings.is_postgres else "ALTER TABLE users ADD COLUMN totp_secret VARCHAR(64) NOT NULL DEFAULT ''"),
            ("totp_enabled", "ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE" if settings.is_postgres else "ALTER TABLE users ADD COLUMN totp_enabled BOOLEAN NOT NULL DEFAULT FALSE"),
            ("delete_requested_at", "ALTER TABLE users ADD COLUMN IF NOT EXISTS delete_requested_at TIMESTAMP NULL" if settings.is_postgres else "ALTER TABLE users ADD COLUMN delete_requested_at TIMESTAMP NULL"),
            ("scheduled_delete_at", "ALTER TABLE users ADD COLUMN IF NOT EXISTS scheduled_delete_at TIMESTAMP NULL" if settings.is_postgres else "ALTER TABLE users ADD COLUMN scheduled_delete_at TIMESTAMP NULL"),
        ]
        with engine.begin() as conn:
            for col_name, ddl in migrations:
                if col_name not in user_cols:
                    conn.execute(text(ddl))
    if inspector.has_table("follows"):
        follow_cols = {col["name"] for col in inspector.get_columns("follows")}
        if "status" not in follow_cols:
            with engine.begin() as conn:
                ddl = (
                    "ALTER TABLE follows ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'accepted'"
                    if settings.is_postgres
                    else "ALTER TABLE follows ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'accepted'"
                )
                conn.execute(text(ddl))


def init_db(force: bool = False) -> None:
    """Concurrency-safe pgvector/table initialization (uses Postgres advisory lock across workers)."""
    global _schema_initialized
    from . import models  # noqa: F401  (register mappers)

    if not force and _schema_initialized and settings.is_postgres:
        settings.upload_path.mkdir(parents=True, exist_ok=True)
        return

    with _schema_lock:
        if not force and not _schema_needs_migration():
            _schema_initialized = True
            settings.upload_path.mkdir(parents=True, exist_ok=True)
            return

        if settings.is_postgres:
            # Serialize concurrent Vercel cold starts & multi-worker Docker startup to avoid pg_type_typname_nsp_index races.
            with engine.connect() as lock_conn:
                lock_conn.execute(text("SELECT pg_advisory_lock(:lock_id)"), {"lock_id": _SCHEMA_ADVISORY_LOCK_ID})
                try:
                    if force or _schema_needs_migration():
                        _apply_schema_and_migrations()
                finally:
                    try:
                        lock_conn.execute(text("SELECT pg_advisory_unlock(:lock_id)"), {"lock_id": _SCHEMA_ADVISORY_LOCK_ID})
                    except Exception:
                        pass
        else:
            _apply_schema_and_migrations()

        _schema_initialized = True
    settings.upload_path.mkdir(parents=True, exist_ok=True)
