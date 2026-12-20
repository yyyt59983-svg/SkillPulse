"""Interactive CLI and startup preflight checker for live SkillPulse OTP delivery."""

from __future__ import annotations

import getpass
from pathlib import Path
import re
import smtplib
import sys

from dotenv import dotenv_values

from .config import BACKEND_DIR, Settings
from .services.notify import mask_email


def normalize_app_password(raw: str) -> str:
    """Remove copy-pasted spaces from a 16-character Google App Password."""
    return re.sub(r"\s+", "", (raw or "").strip())


def upsert_env_values(env_path: Path, updates: dict[str, str]) -> None:
    """Update existing KEY=VALUE lines in .env (or append missing keys) while preserving comments."""
    lines = env_path.read_text(encoding="utf-8").splitlines() if env_path.exists() else []
    remaining = dict(updates)
    new_lines: list[str] = []

    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in line:
            new_lines.append(line)
            continue
        key, _ = line.split("=", 1)
        clean_key = key.strip()
        if clean_key in remaining:
            new_lines.append(f"{clean_key}={remaining.pop(clean_key)}")
        else:
            new_lines.append(line)

    for key, value in remaining.items():
        new_lines.append(f"{key}={value}")

    env_path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")


def verify_smtp_login(smtp_user: str, smtp_password: str, host: str = "smtp.gmail.com", port: int = 587) -> tuple[bool, str]:
    """Verify SMTP credentials against Gmail/SMTP without leaving lingering sockets."""
    try:
        with smtplib.SMTP(host, port, timeout=15) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()
            server.login(smtp_user.strip(), normalize_app_password(smtp_password))
        return True, "Gmail SMTP login verified successfully."
    except Exception as exc:  # noqa: BLE001
        return False, str(exc)


def _load_env_settings(env_path: Path) -> Settings:
    raw = {k.lower(): v for k, v in dotenv_values(env_path).items() if k and v is not None}
    return Settings.model_validate(raw)


def check_status(env_path: Path | None = None) -> int:
    """Print live OTP readiness for launcher scripts. Returns 0 if email is ready, 2 if setup needed."""
    target_env = env_path or (BACKEND_DIR / ".env")
    cfg = _load_env_settings(target_env)
    email_ready = bool((cfg.smtp_user.strip() and cfg.smtp_password.strip()) or cfg.resend_api_key.strip())
    firebase_ready = cfg.firebase_enabled
    sms_provider = (
        "Twilio"
        if (cfg.twilio_account_sid.strip() and cfg.twilio_auth_token.strip() and cfg.twilio_from.strip())
        else "Fast2SMS"
        if cfg.fast2sms_api_key.strip()
        else "SMS Webhook"
        if cfg.sms_webhook_url.strip()
        else f"Firebase Phone Auth ({cfg.firebase_project_id.strip()})"
        if firebase_ready
        else ""
    )

    if email_ready:
        via = f"Gmail ({mask_email(cfg.smtp_user.strip())})" if cfg.smtp_user.strip() else "Resend API"
        print(f"  [OTP Email] READY  -> {via}")
    elif firebase_ready:
        print(f"  [OTP Email] READY  -> Firebase Google Verification ({cfg.firebase_project_id.strip()})")
    else:
        print("  [OTP Email] NOT CONFIGURED (OTPs currently print only in the backend terminal)")

    if sms_provider:
        print(f"  [OTP SMS]   READY  -> {sms_provider}")
    else:
        print("  [OTP SMS]   OPTIONAL (not set -> Email OTP + free Authenticator App 2FA active)")

    return 0 if (email_ready or firebase_ready) else 2


def interactive_setup(env_path: Path | None = None) -> int:
    """Guide the user through saving Firebase Phone/Google Auth or Gmail SMTP into backend/.env."""
    target_env = env_path or (BACKEND_DIR / ".env")
    cfg = _load_env_settings(target_env)

    print("============================================================")
    print("  SkillPulse Live OTP Setup (Works for Every User & Device)")
    print("============================================================")
    print("Choose how SkillPulse should deliver live OTPs (zero Twilio needed):")
    print("  [1] Firebase Phone + Google Auth (Recommended - Google sends real SMS to all users)")
    print("  [2] Gmail SMTP Email OTP + optional Fast2SMS / Webhook\n")
    choice = input("Select option [1/2, default 1]: ").strip() or "1"

    updates: dict[str, str] = {"OTP_DEV_MODE": "false", "OTP_REQUIRE_EXTERNAL": "true"}

    if choice == "1":
        print("\nOpen https://console.firebase.google.com -> Project Settings -> Web app")
        print("(Make sure Phone and Google sign-in methods are enabled in Authentication).\n")
        api_key = input(f"FIREBASE_API_KEY [{cfg.firebase_api_key.strip() or 'required'}]: ").strip() or cfg.firebase_api_key.strip()
        project_id = input(f"FIREBASE_PROJECT_ID [{cfg.firebase_project_id.strip() or 'required'}]: ").strip() or cfg.firebase_project_id.strip()
        default_domain = cfg.firebase_auth_domain.strip() or (f"{project_id}.firebaseapp.com" if project_id else "")
        auth_domain = input(f"FIREBASE_AUTH_DOMAIN [{default_domain or 'required'}]: ").strip() or default_domain
        app_id = input(f"FIREBASE_APP_ID [{cfg.firebase_app_id.strip() or 'required'}]: ").strip() or cfg.firebase_app_id.strip()
        if not (api_key and project_id and auth_domain and app_id):
            print("[ERROR] All four Firebase Web App config values are required.")
            return 1
        updates.update(
            {
                "FIREBASE_API_KEY": api_key,
                "FIREBASE_PROJECT_ID": project_id,
                "FIREBASE_AUTH_DOMAIN": auth_domain,
                "FIREBASE_APP_ID": app_id,
            }
        )
        print("\nOptional: Add Gmail SMTP if you also want 6-digit Email OTP codes instead of Google Sign-In verify.")
        smtp_user = input(f"Sender Gmail address [{cfg.smtp_user.strip() or 'press Enter to skip'}]: ").strip() or cfg.smtp_user.strip()
        if smtp_user:
            raw_pass = getpass.getpass("16-char Google App Password (hidden): ")
            smtp_password = normalize_app_password(raw_pass) or normalize_app_password(cfg.smtp_password)
            if smtp_password:
                ok, detail = verify_smtp_login(smtp_user, smtp_password, cfg.smtp_host.strip() or "smtp.gmail.com", cfg.smtp_port)
                print(f"[{'OK' if ok else 'WARNING'}] {detail}")
                updates.update({"SMTP_HOST": "smtp.gmail.com", "SMTP_PORT": "587", "SMTP_USER": smtp_user, "SMTP_PASSWORD": smtp_password})
    else:
        print("\nCreate a 16-character Google App Password: https://myaccount.google.com/apppasswords\n")
        default_user = cfg.smtp_user.strip()
        smtp_user = input(f"Sender Gmail address [{default_user or 'e.g. you@gmail.com'}]: ").strip() or default_user
        if not smtp_user or "@" not in smtp_user:
            print("[ERROR] A valid sender Gmail address is required.")
            return 1

        raw_pass = getpass.getpass("16-char Google App Password (spaces ok, hidden while typing): ")
        smtp_password = normalize_app_password(raw_pass) or normalize_app_password(cfg.smtp_password)
        if not smtp_password:
            print("[ERROR] Google App Password cannot be empty.")
            return 1

        print("\nTesting Gmail SMTP login...")
        ok, detail = verify_smtp_login(smtp_user, smtp_password, cfg.smtp_host.strip() or "smtp.gmail.com", cfg.smtp_port)
        if not ok:
            print(f"[WARNING] Live Gmail login test returned: {detail}")
            if input("Save credentials to backend/.env anyway? [y/N]: ").strip().lower() not in {"y", "yes"}:
                return 1
        else:
            print(f"[OK] {detail}")

        print("\nOptional Mobile SMS without Twilio (press Enter to skip — free Authenticator App 2FA works automatically):")
        fast2sms_key = input(f"Fast2SMS API key (India) [{('configured' if cfg.fast2sms_api_key.strip() else 'skip')}]: ").strip()
        webhook_url = ""
        if not fast2sms_key and not cfg.fast2sms_api_key.strip():
            webhook_url = input(f"Custom SMS Webhook URL [{('configured' if cfg.sms_webhook_url.strip() else 'skip')}]: ").strip()

        updates.update({"SMTP_HOST": "smtp.gmail.com", "SMTP_PORT": "587", "SMTP_USER": smtp_user, "SMTP_PASSWORD": smtp_password})
        if fast2sms_key:
            updates["FAST2SMS_API_KEY"] = fast2sms_key
        if webhook_url:
            updates["SMS_WEBHOOK_URL"] = webhook_url

    upsert_env_values(target_env, updates)
    print(f"\n[SAVED] Updated {target_env}")
    print("Run run-app.bat or run-mobile.bat now to send real OTPs across every device.")
    return 0


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if "--check" in args:
        return check_status()
    return interactive_setup()


if __name__ == "__main__":
    raise SystemExit(main())
