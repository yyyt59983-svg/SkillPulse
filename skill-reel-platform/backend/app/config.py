from functools import lru_cache
import os
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROOT_DIR = BACKEND_DIR.parent
IS_VERCEL = bool(os.environ.get("VERCEL"))


class Settings(BaseSettings):
    """Runtime configuration. Values come from backend/.env, root .env or the environment."""

    app_name: str = "SkillPulse API"
    api_prefix: str = "/api"
    secret_key: str = "skillpulse-dev-secret-change-me-in-production-2026"
    access_token_expire_minutes: int = 60 * 24 * 7
    database_url: str = Field(
        default="sqlite:////tmp/skillpulse.db" if IS_VERCEL else "sqlite:///./skillpulse.db"
    )
    upload_dir: str = Field(
        default="/tmp/skillpulse_uploads" if IS_VERCEL else str(BACKEND_DIR / "uploads")
    )
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"
    embedding_dim: int = 384
    embedding_api_url: str = ""
    embedding_api_key: str = ""
    embedding_model: str = "text-embedding-3-small"
    max_upload_mb: int = 80

    # --- OTP sign-in delivery ---
    # Email: Gmail SMTP (smtp.gmail.com + App Password) or Resend (https://resend.com).
    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    resend_api_key: str = ""
    email_from: str = "SkillPulse <onboarding@resend.dev>"
    # Mobile: Twilio (paid account sends to any number), Fast2SMS (India), or generic SMS webhook.
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_from: str = ""
    fast2sms_api_key: str = ""
    sms_webhook_url: str = ""
    sms_webhook_token: str = ""
    otp_expire_minutes: int = 10
    otp_resend_seconds: int = 30
    otp_max_attempts: int = 5
    otp_dev_mode: bool = False
    otp_require_external: bool = False
    default_country_code: str = "+91"

    # --- Firebase Phone & Google Auth (zero-Twilio SMS OTPs to all users) ---
    firebase_api_key: str = ""
    firebase_auth_domain: str = ""
    firebase_project_id: str = ""
    firebase_app_id: str = ""

    model_config = SettingsConfigDict(
        env_file=(str(BACKEND_DIR / ".env"), str(ROOT_DIR / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [item.strip() for item in self.cors_origins.split(",") if item.strip()]
        for env_key in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"):
            host = os.environ.get(env_key, "").strip()
            if host:
                origin = host if host.startswith(("http://", "https://")) else f"https://{host}"
                if origin not in origins:
                    origins.append(origin)
        return origins

    @property
    def upload_path(self) -> Path:
        return Path(self.upload_dir).resolve()

    @property
    def is_postgres(self) -> bool:
        return self.database_url.startswith("postgresql")

    @property
    def firebase_enabled(self) -> bool:
        return bool(
            self.firebase_api_key.strip()
            and self.firebase_auth_domain.strip()
            and self.firebase_project_id.strip()
            and self.firebase_app_id.strip()
        )

    @property
    def firebase_public_config(self) -> dict:
        return {
            "enabled": self.firebase_enabled,
            "api_key": self.firebase_api_key.strip(),
            "auth_domain": self.firebase_auth_domain.strip(),
            "project_id": self.firebase_project_id.strip(),
            "app_id": self.firebase_app_id.strip(),
        }


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
