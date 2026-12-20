# Full-stack production container: React SPA + FastAPI + WebSockets + SQLite/pgvector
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
    UPLOAD_DIR=/app/uploads

WORKDIR /app

COPY skill-reel-platform/backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY skill-reel-platform/backend/app ./app
COPY skill-reel-platform/backend/seed_assets ./seed_assets
COPY --from=frontend-build /frontend/dist /app/frontend_dist

RUN mkdir -p /app/uploads

EXPOSE 8000

CMD ["sh", "-c", "python -m app.seed --demo --sample-feed && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
