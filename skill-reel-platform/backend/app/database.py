from collections.abc import Generator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from .config import IS_VERCEL, settings


class Base(DeclarativeBase):
    pass


def _engine_kwargs(url: str) -> dict:
    if url.startswith("sqlite"):
        return {"connect_args": {"check_same_thread": False}}
    kwargs: dict = {"pool_pre_ping": True}
    if IS_VERCEL:
        kwargs["poolclass"] = NullPool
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


def init_db() -> None:
    """Enable pgvector on PostgreSQL, then create all tables."""
    from . import models  # noqa: F401  (register mappers)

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
            ("cover_url", "ALTER TABLE users ADD COLUMN cover_url TEXT NOT NULL DEFAULT ''"),
            ("token_version", "ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1"),
            ("failed_login_attempts", "ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0"),
            ("locked_until", "ALTER TABLE users ADD COLUMN locked_until TIMESTAMP NULL"),
            ("totp_secret", "ALTER TABLE users ADD COLUMN totp_secret VARCHAR(64) NOT NULL DEFAULT ''"),
            ("totp_enabled", "ALTER TABLE users ADD COLUMN totp_enabled BOOLEAN NOT NULL DEFAULT FALSE"),
            ("delete_requested_at", "ALTER TABLE users ADD COLUMN delete_requested_at TIMESTAMP NULL"),
            ("scheduled_delete_at", "ALTER TABLE users ADD COLUMN scheduled_delete_at TIMESTAMP NULL"),
        ]
        with engine.begin() as conn:
            for col_name, ddl in migrations:
                if col_name not in user_cols:
                    conn.execute(text(ddl))
    if inspector.has_table("follows"):
        follow_cols = {col["name"] for col in inspector.get_columns("follows")}
        if "status" not in follow_cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE follows ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'accepted'"))
    settings.upload_path.mkdir(parents=True, exist_ok=True)
