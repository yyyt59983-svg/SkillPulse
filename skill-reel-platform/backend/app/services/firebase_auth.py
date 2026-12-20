"""Cryptographic verification of Firebase Authentication RS256 ID tokens."""

from __future__ import annotations

import re
import threading
import time

from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from cryptography.x509 import load_pem_x509_certificate
from fastapi import HTTPException, status
import httpx
import jwt

from ..config import settings
from ..security import canonical_gmail
from .notify import normalize_phone

FIREBASE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"

_cert_lock = threading.Lock()
_cert_cache: dict[str, str] = {}
_cert_expires_at: float = 0.0


def _max_age_seconds(cache_control: str | None) -> int:
    if not cache_control:
        return 300
    match = re.search(r"max-age=(\d+)", cache_control)
    if not match:
        return 300
    return max(60, min(86400, int(match.group(1))))


def fetch_firebase_certs(force_refresh: bool = False) -> dict[str, str]:
    """Fetch and cache Google's X.509 certificates for Firebase securetoken verification."""
    global _cert_cache, _cert_expires_at
    now = time.time()
    with _cert_lock:
        if not force_refresh and _cert_cache and now < _cert_expires_at:
            return dict(_cert_cache)

    try:
        response = httpx.get(FIREBASE_CERTS_URL, timeout=10)
        response.raise_for_status()
        certs = response.json()
        if not isinstance(certs, dict) or not certs:
            raise ValueError("Empty Firebase certificate response.")
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Could not fetch Firebase signing certificates: {exc}",
        ) from exc

    ttl = _max_age_seconds(response.headers.get("cache-control"))
    with _cert_lock:
        _cert_cache = {str(k): str(v) for k, v in certs.items()}
        _cert_expires_at = time.time() + ttl
        return dict(_cert_cache)


def verify_firebase_id_token(
    id_token: str,
    *,
    expected_phone: str = "",
    expected_email: str = "",
    require_verified_email: bool = False,
) -> dict:
    """Verify a Firebase ID token against Google's X.509 certificates and expected identity claims."""
    project_id = settings.firebase_project_id.strip()
    if not project_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Firebase authentication is not configured on the server.",
        )

    token = (id_token or "").strip()
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing Firebase verification token.")

    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed Firebase verification token.") from exc

    if header.get("alg") != "RS256" or not header.get("kid"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unsupported Firebase token header.")

    kid = str(header["kid"])
    certs = fetch_firebase_certs()
    pem = certs.get(kid)
    if not pem:
        certs = fetch_firebase_certs(force_refresh=True)
        pem = certs.get(kid)
    if not pem:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unknown Firebase signing key.")

    try:
        cert = load_pem_x509_certificate(pem.encode("utf-8"))
        public_key = cert.public_key()
        if not isinstance(public_key, RSAPublicKey):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unsupported Firebase public key type.")
        claims = jwt.decode(
            token,
            public_key,
            algorithms=["RS256"],
            audience=project_id,
            issuer=f"https://securetoken.google.com/{project_id}",
            leeway=15,
            options={"require": ["exp", "iat", "sub", "aud", "iss"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Firebase verification session expired. Verify again.") from exc
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Firebase verification token.") from exc

    if not str(claims.get("sub") or "").strip():
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Firebase subject.")

    if expected_phone:
        token_phone = normalize_phone(str(claims.get("phone_number") or ""))
        wanted_phone = normalize_phone(expected_phone)
        if not token_phone or token_phone != wanted_phone:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Verified Firebase phone number does not match this account.",
            )

    if expected_email:
        token_email = str(claims.get("email") or "").strip().lower()
        if not token_email or canonical_gmail(token_email) != canonical_gmail(expected_email):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Verified Gmail account does not match the account Gmail address.",
            )
        if require_verified_email and not bool(claims.get("email_verified")):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Please complete Gmail verification in your Google account first.",
            )

    return claims
