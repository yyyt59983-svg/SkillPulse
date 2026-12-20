from collections import defaultdict, deque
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


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter per client IP and bucket."""

    def __init__(self, sensitive_limit: int = 120, general_limit: int = 600, window_seconds: int = 60) -> None:
        self.sensitive_limit = sensitive_limit
        self.general_limit = general_limit
        self.window_seconds = window_seconds
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()

    def check(self, key: str, limit: int) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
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
            ip = client_ip(request) or "local"
            allowed, retry_after = rate_limiter.check(f"{bucket}:{ip}", limit)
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
