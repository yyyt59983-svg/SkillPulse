from collections import defaultdict, deque
import hashlib
import threading
import time

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from .security import client_ip

_SENSITIVE_PREFIXES = (
    "/api/auth/",
    "/api/settings/password",
    "/api/settings/account",
    "/api/settings/security-otp",
)


def _client_bucket_key(request: Request, bucket: str) -> str:
    """Isolate authenticated users sharing an office/college IP while keeping unauth checks per-IP."""
    ip = client_ip(request) or "local"
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        token = auth[7:].strip()
        if token:
            digest = hashlib.sha256(token.encode("utf-8")).hexdigest()[:12]
            return f"{bucket}:{ip}:{digest}"
    return f"{bucket}:{ip}"


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter with bounded memory under high traffic."""

    def __init__(self, sensitive_limit: int = 240, general_limit: int = 1200, window_seconds: int = 60) -> None:
        self.sensitive_limit = sensitive_limit
        self.general_limit = general_limit
        self.window_seconds = window_seconds
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._ops = 0

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()
            self._ops = 0

    def _prune_stale(self, cutoff: float) -> None:
        stale_keys: list[str] = []
        for k, q in self._hits.items():
            while q and q[0] <= cutoff:
                q.popleft()
            if not q:
                stale_keys.append(k)
        for k in stale_keys:
            self._hits.pop(k, None)

    def check(self, key: str, limit: int) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            self._ops += 1
            if self._ops >= 256 or len(self._hits) > 5000:
                self._prune_stale(cutoff)
                self._ops = 0
            bucket = self._hits[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                retry_after = max(1, int(self.window_seconds - (now - bucket[0])))
                return False, retry_after
            bucket.append(now)
            return True, 0


rate_limiter = SlidingWindowRateLimiter()


class SecurityLayerMiddleware(BaseHTTPMiddleware):
    """Applies sliding-window rate limits and hardened HTTP security headers across all routes."""

    async def dispatch(self, request: Request, call_next):
        path = request.url.path
        if path.startswith("/api/"):
            is_sensitive = path.startswith(_SENSITIVE_PREFIXES)
            bucket = "sensitive" if is_sensitive else "api"
            limit = rate_limiter.sensitive_limit if is_sensitive else rate_limiter.general_limit
            rate_key = _client_bucket_key(request, bucket)
            allowed, retry_after = rate_limiter.check(rate_key, limit)
            if not allowed:
                return JSONResponse(
                    status_code=429,
                    content={"detail": f"Too many requests. Try again in {retry_after} seconds."},
                    headers={"Retry-After": str(retry_after)},
                )

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
        if path.startswith("/api/auth/") or path.startswith("/api/settings"):
            response.headers["Cache-Control"] = "no-store"
        return response
