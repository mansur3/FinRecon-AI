# FinRecon AI — Enterprise Deployment Guide

## Cloud Run / AI Studio Managed Deployment
The primary web workspace runs directly via Node.js (`server.ts` on port `3000`) with embedded Python 3.11 (`python_engine/`), Ghostscript, ImageMagick, Gemini extraction, and multi-tenant Firestore persistence (`ai-studio-finreconai-f34c91f4-a651-45a0-ae27-9cb315c74bd8`).

1. Configure runtime environment variables: `GEMINI_API_KEY`, `APP_URL`.
2. Deploy security rules: `firebase deploy --only firestore:rules`.
3. Build and start: `npm run build && npm start`.

## Dedicated VPC / PostgreSQL + Celery Deployment (`docker-compose.yml`)
For enterprises requiring dedicated PostgreSQL 16 + Redis + Celery async workers:
1. Export `GEMINI_API_KEY` and `POSTGRES_PASSWORD`.
2. Run database migrations: `docker compose run --rm api alembic upgrade head`.
3. Launch services: `docker compose up -d --build`.
4. Scrape Prometheus telemetry at `http://localhost:9090`.
