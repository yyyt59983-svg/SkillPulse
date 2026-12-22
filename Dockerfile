# Full-stack production container: React SPA + multi-worker FastAPI + WebSockets + PostgreSQL/pgvector
FROM node:20-alpine AS frontend-build

WORKDIR /frontend
COPY skill-reel-platform/frontend/package.json skill-reel-platform/frontend/package-lock.json ./
RUN npm ci

COPY skill-reel-platform/frontend ./
# Empty VITE_API_URL uses same-origin /api and wss:// on the deployed domain.
ENV VITE_API_URL=
RUN npm run build


FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    SKILLPULSE_FRONTEND_DIST=/app/frontend_dist \
    UPLOAD_DIR=/app/uploads \
    WEB_CONCURRENCY=4

WORKDIR /app

COPY skill-reel-platform/backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY skill-reel-platform/backend/app ./app
COPY --from=frontend-build /frontend/dist /app/frontend_dist

RUN mkdir -p /app/uploads

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=4 \
  CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"8000\")}/api/health', timeout=4)"

CMD ["sh", "-c", "python -m app.seed && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers ${WEB_CONCURRENCY:-4} --limit-concurrency 256 --backlog 2048 --timeout-keep-alive 30 --proxy-headers --forwarded-allow-ips '*'"]
