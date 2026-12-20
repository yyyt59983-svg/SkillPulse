"""OTP delivery through real email (Resend) and real SMS (Twilio).

Both providers are configured with environment variables. When a provider key
is missing the send is skipped and the caller reports the channel as not sent,
so local development can still use a dev code shown on screen.
"""

import asyncio
from collections.abc import Coroutine
from email.message import EmailMessage
import re
import smtplib
from typing import Any

import httpx

from ..config import settings

RESEND_ENDPOINT = "https://api.resend.com/emails"


def normalize_phone(raw: str | None) -> str:
    """Turn a typed phone number into E.164 form, e.g. '98765 43210' -> '+919876543210'."""
    text = (raw or "").strip()
    if not text:
        return ""
    has_plus = text.startswith("+")
    digits = re.sub(r"\D", "", text)
    if not digits:
        return ""
    if has_plus:
        return f"+{digits}"
    if len(digits) == 10:
        return f"{settings.default_country_code}{digits}"
    if len(digits) == 11 and digits.startswith("0"):
        return f"{settings.default_country_code}{digits[1:]}"
    if len(digits) == 12 and digits.startswith(settings.default_country_code.lstrip("+")):
        return f"+{digits}"
    return f"+{digits}"


def mask_email(email: str) -> str:
    if "@" not in email:
        return email
    local, domain = email.split("@", 1)
    shown = local[:2] if len(local) > 2 else local[:1]
    return f"{shown}{'*' * max(3, len(local) - len(shown))}@{domain}"


def mask_phone(phone: str) -> str:
    if not phone:
        return ""
    digits = re.sub(r"\D", "", phone)
    if len(digits) < 4:
        return "*" * len(digits)
    return f"+{digits[:2]} ***** {digits[-4:]}"


def smtp_configured() -> bool:
    return bool(settings.smtp_host.strip() and settings.smtp_user.strip() and settings.smtp_password.strip())


def email_configured() -> bool:
    return smtp_configured() or bool(settings.resend_api_key.strip())


def sms_configured() -> bool:
    twilio_ok = bool(settings.twilio_account_sid.strip() and settings.twilio_auth_token.strip() and settings.twilio_from.strip())
    return twilio_ok or bool(settings.fast2sms_api_key.strip()) or bool(settings.sms_webhook_url.strip())


def _send_smtp_sync(to_email: str, subject: str, html: str, text: str) -> str | None:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"SkillPulse <{settings.smtp_user.strip()}>"
    msg["To"] = to_email
    msg.set_content(text)
    msg.add_alternative(html, subtype="html")
    try:
        with smtplib.SMTP(settings.smtp_host.strip(), settings.smtp_port, timeout=15) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()
            server.login(settings.smtp_user.strip(), settings.smtp_password.strip())
            server.send_message(msg)
        return None
    except Exception as exc:  # noqa: BLE001
        return f"Gmail SMTP error: {exc}"


async def _send_email(to_email: str, subject: str, html: str, text: str) -> str | None:
    if smtp_configured():
        return await asyncio.to_thread(_send_smtp_sync, to_email, subject, html, text)
    if settings.resend_api_key.strip():
        return await _send_resend(to_email, subject, html, text)
    return "Email provider is not configured (set SMTP_USER & SMTP_PASSWORD for Gmail, or RESEND_API_KEY in backend/.env)."


async def _send_resend(to_email: str, subject: str, html: str, text: str) -> str | None:
    """Return None on success, or an error message string."""
    if not email_configured():
        return "Email provider is not configured."
    headers = {
        "Authorization": f"Bearer {settings.resend_api_key.strip()}",
        "Content-Type": "application/json",
    }
    payload = {"from": settings.email_from, "to": [to_email], "subject": subject, "html": html, "text": text}
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post(RESEND_ENDPOINT, headers=headers, json=payload)
    except httpx.HTTPError as exc:
        return f"Email provider is unreachable: {exc}"
    if response.status_code >= 400:
        return f"Email provider error ({response.status_code}): {response.text[:240]}"
    return None


async def _send_fast2sms(to_phone: str, code: str) -> str | None:
    """Send OTP via Fast2SMS (India 10-digit mobile numbers)."""
    api_key = settings.fast2sms_api_key.strip()
    if not api_key:
        return "Fast2SMS is not configured."
    digits = re.sub(r"\D", "", to_phone)
    local10 = digits[-10:] if len(digits) >= 10 else digits
    headers = {"authorization": api_key, "Content-Type": "application/json"}
    payload = {"route": "otp", "variables_values": code, "numbers": local10}
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post("https://www.fast2sms.com/dev/bulkV2", headers=headers, json=payload)
    except httpx.HTTPError as exc:
        return f"Fast2SMS unreachable: {exc}"
    if response.status_code >= 400:
        return f"Fast2SMS error ({response.status_code}): {response.text[:240]}"
    return None


async def _send_sms_webhook(to_phone: str, body: str, code: str) -> str | None:
    """Send SMS via a custom HTTPS SMS gateway webhook."""
    url = settings.sms_webhook_url.strip()
    if not url:
        return "SMS webhook is not configured."
    headers = {"Content-Type": "application/json"}
    if settings.sms_webhook_token.strip():
        headers["Authorization"] = f"Bearer {settings.sms_webhook_token.strip()}"
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post(url, headers=headers, json={"to": to_phone, "body": body, "code": code})
    except httpx.HTTPError as exc:
        return f"SMS webhook unreachable: {exc}"
    if response.status_code >= 400:
        return f"SMS webhook error ({response.status_code}): {response.text[:240]}"
    return None


async def _send_sms(to_phone: str, body: str, code: str) -> str | None:
    if settings.twilio_account_sid.strip() and settings.twilio_auth_token.strip() and settings.twilio_from.strip():
        return await _send_twilio(to_phone, body)
    if settings.fast2sms_api_key.strip():
        return await _send_fast2sms(to_phone, code)
    if settings.sms_webhook_url.strip():
        return await _send_sms_webhook(to_phone, body, code)
    return "SMS provider is not configured (set TWILIO_* or FAST2SMS_API_KEY or SMS_WEBHOOK_URL in backend/.env)."


async def _send_twilio(to_phone: str, body: str) -> str | None:
    """Return None on success, or an error message string."""
    if not (settings.twilio_account_sid.strip() and settings.twilio_auth_token.strip() and settings.twilio_from.strip()):
        return "SMS provider is not configured (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN & TWILIO_FROM in backend/.env)."
    sid = settings.twilio_account_sid.strip()
    url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json"
    data = {"From": settings.twilio_from.strip(), "To": to_phone, "Body": body}
    try:
        async with httpx.AsyncClient(timeout=15, auth=(sid, settings.twilio_auth_token.strip())) as client:
            response = await client.post(url, data=data)
    except httpx.HTTPError as exc:
        return f"SMS provider is unreachable: {exc}"
    if response.status_code >= 400:
        return f"SMS provider error ({response.status_code}): {response.text[:240]}"
    return None


def otp_email_html(code: str, minutes: int) -> str:
    return (
        '<div style="font-family:Inter,Arial,sans-serif;background:#F4F6FA;padding:28px;">'
        '<div style="max-width:440px;margin:0 auto;background:#ffffff;border:1px solid #E2E8F0;border-radius:16px;padding:28px;">'
        '<p style="margin:0 0 8px;font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#64748B;">SkillPulse sign-in</p>'
        '<h1 style="margin:0 0 12px;font-size:22px;color:#0F172A;">Your verification code</h1>'
        f'<p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475569;">Enter this code to finish signing in. It expires in {minutes} minutes.</p>'
        f'<div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#0F172A;background:#F1F5F9;border-radius:12px;padding:16px 8px;text-align:center;">{code}</div>'
        '<p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#64748B;">If you did not ask for this code, ignore this email. Never share this code with anyone.</p>'
        "</div></div>"
    )


async def deliver_dual_otp(
    email: str,
    phone: str,
    email_code: str,
    phone_code: str,
    minutes: int,
    purpose_label: str = "sign-in",
) -> dict:
    """Send distinct verification codes to email and mobile in parallel."""
    subject = f"Your SkillPulse {purpose_label} email code"
    text = (
        f"Your SkillPulse email verification code for {purpose_label} is {email_code}. "
        f"It expires in {minutes} minutes. Do not share this code with anyone."
    )
    html = otp_email_html(email_code, minutes)
    sms_body = f"Your SkillPulse mobile verification code for {purpose_label} is {phone_code}. Valid for {minutes} minutes."

    jobs: list[tuple[str, Coroutine[Any, Any, str | None]]] = []
    if email:
        jobs.append(("email", _send_email(email, subject, html, text)))
    if phone:
        jobs.append(("sms", _send_sms(phone, sms_body, phone_code)))

    result: dict = {"email": False, "sms": False, "errors": [], "attempted": {"email": bool(email), "sms": bool(phone)}}
    if not jobs:
        result["errors"].append("No email or mobile number is saved on this account.")
        return result

    outcomes = await asyncio.gather(*[job for _, job in jobs], return_exceptions=True)
    for (channel, _), outcome in zip(jobs, outcomes):
        if isinstance(outcome, Exception):
            result["errors"].append(f"{channel}: {outcome}")
        elif outcome:
            result["errors"].append(f"{channel}: {outcome}")
        else:
            result[channel] = True
    return result


async def deliver_otp(email: str, phone: str, code: str, minutes: int) -> dict:
    """Send a code to email and mobile in parallel. Returns per-channel status."""
    return await deliver_dual_otp(email, phone, code, code, minutes, purpose_label="verification")


def log_terminal_otps(
    purpose_label: str,
    email: str,
    email_code: str,
    email_sent: bool,
    phone: str,
    phone_code: str,
    sms_sent: bool,
) -> None:
    """Print unconfigured-channel OTPs to the backend server terminal (never to the web response)."""
    lines: list[str] = []
    if email and not email_sent:
        lines.append(f"  EMAIL OTP -> {email} : {email_code}")
    if phone and not sms_sent:
        lines.append(f"  PHONE OTP -> {phone} : {phone_code}")
    if lines:
        print(f"\n=== SkillPulse {purpose_label.upper()} OTP (local backend terminal) ===", flush=True)
        for line in lines:
            print(line, flush=True)
        print("==============================================================\n", flush=True)
