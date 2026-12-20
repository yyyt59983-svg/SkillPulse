<div align="center">

<img src="skill-reel-platform/frontend/public/skillpulse-logo.jpg" alt="SkillPulse Logo" width="120" />

# SkillPulse

**Career Reels, Closed-Loop Explainable Skill AI, QR Certificate Verification & Dual-Portal RBAC Platform**

[![Download Windows EXE](https://img.shields.io/badge/Download_Windows-.EXE-0078D4?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/yyyt59983-svg/SkillPulse/releases/latest/download/SkillPulse-Demo.exe)
&nbsp;
[![Download Android APK](https://img.shields.io/badge/Download_Android-.APK-3DDC84?style=for-the-badge&logo=android&logoColor=0f172a)](https://github.com/yyyt59983-svg/SkillPulse/releases/latest/download/SkillPulse-Demo.apk)
&nbsp;
[![Download Source ZIP](https://img.shields.io/badge/Download_Source-ZIP-E8553F?style=for-the-badge)](https://github.com/yyyt59983-svg/SkillPulse/archive/refs/heads/main.zip)
&nbsp;
[![Clone Repo](https://img.shields.io/badge/GitHub-Releases-0f172a?style=for-the-badge&logo=github)](https://github.com/yyyt59983-svg/SkillPulse/releases)

![React 18](https://img.shields.io/badge/Frontend-React%2018%20%2B%20TypeScript-61DAFB?style=flat-square&logo=react&logoColor=0f172a)
![FastAPI](https://img.shields.io/badge/Backend-FastAPI%200.115-009688?style=flat-square&logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/Vector%20DB-PostgreSQL%20pgvector%20%7C%20SQLite-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![TailwindCSS](https://img.shields.io/badge/Styling-Tailwind%20CSS%203-38BDF8?style=flat-square&logo=tailwindcss&logoColor=0f172a)
![Pytest](https://img.shields.io/badge/Tests-32%20Passed-10B981?style=flat-square)

</div>

---

## Download & Run Demo (`.EXE`, `.APK`, or Source)

Choose whichever installer fits your device:

| Platform | Download | Notes |
| --- | --- | --- |
| **Windows PC (`.exe`)** | **[SkillPulse-Demo.exe](https://github.com/yyyt59983-svg/SkillPulse/releases/latest/download/SkillPulse-Demo.exe)** | Standalone desktop app (FastAPI + React + seeded SQLite). No Python or Node.js required. |
| **Android Mobile (`.apk`)** | **[SkillPulse-Demo.apk](https://github.com/yyyt59983-svg/SkillPulse/releases/latest/download/SkillPulse-Demo.apk)** | Standalone 9:16 mobile APK with built-in demo engine, QR scanner & camera support. |
| **Source / Developer ZIP** | **[SkillPulse Main ZIP](https://github.com/yyyt59983-svg/SkillPulse/archive/refs/heads/main.zip)** | Extract and double-click **`run-app.bat`** (desktop + LAN) or **`run-mobile.bat`** (9:16 mobile). |

> Binary releases (`.exe` & `.apk`) are built automatically by GitHub Actions in [build-demo-releases.yml](.github/workflows/build-demo-releases.yml) and published on the [Releases page](https://github.com/yyyt59983-svg/SkillPulse/releases). To build the Windows `.exe` locally, run `skill-reel-platform\build-exe.bat`.

Use the **Quick Demo Login (1-click test)** buttons directly on the Sign In screen (or sign in manually with the credentials below).

### Demo Test Accounts

| Portal Role | Test Email | Password | What It Includes Out-of-the-Box |
| --- | --- | --- | --- |
| **Job Seeker** | `aarav@skillpulse.dev` | `demo1234` | Parsed PDF resume, Verified & Pending certificates, 1 showcase video reel, 1 active Interview application |
| **Job Seeker (Gmail)** | `riyaverma.demo@gmail.com` | `Demo@2026` | Gmail-verified seeker (`+91 98765 01234`) for testing dual-channel OTP & security settings |
| **Company** | `recruiter@technova.dev` | `demo1234` | Verified company (`TechNova Labs`) with 2 live jobs, 2 reels, and applicant pipeline |
| **Company (Unverified)** | `talent@cloudforge.dev` | `demo1234` | Company (`CloudForge Systems`) with 1 job and 1 reel ready to test company verification |

> If the backend server is offline, the frontend automatically switches to its built-in **`localStorage` demo engine** (`offline.ts`), so all UI flows, Fit % scores, QR tools, and closed-loop tests remain interactive even without Python running.

---

SkillPulse connects **Job Seekers** and **Companies / Job Providers** in a mobile-first (9:16 + desktop responsive) platform. Companies share short career reels tied to open roles, while seekers get an explainable, dynamically updating **Match %** driven by skills, semantic vectors, QR/link-verified certificates, and structured rejection feedback.

### 2-Minute Demo Walkthrough

1. Sign in via **Quick demo login -> Seeker (Aarav)** and browse the **Home** feed to inspect live **Fit %** breakdowns (`50 / 25 / 15 / 10`).
2. Open **Skill AI** to test the **Domain Ranker**, run a hypothetical **What-If** simulation, or log a structured rejection (`Cloud`) and watch the recovery roadmap update.
3. Open **Post+** to upload a certificate image/PDF — watch the device inspect visual look & scan embedded QR/links pre-post — or share your profile using **Profile -> Share / QR** & **QR Scan Spot**.
4. Sign in via **Quick demo login -> Company** (`recruiter@technova.dev`) to inspect applicant **Match %**, move application stages, and post teaser reels in **Studio**.

---

## Key Features

### Dual Portals & Strict RBAC
- **Job Seeker (`job_seeker`)**:
  - **Home Feed**: Community certificate posts, project showcase reels, and company career reels ranked by live Fit %, 1–5 star ratings, likes, comments, shares, and **Quick Apply**.
  - **Skill AI**: Upload PDF/DOCX/TXT resumes, run transparent 4-component job fit analyses, explore **Domain Ranker** softmax probabilities, test hypothetical skills in the **What-If Simulator**, track immutable analysis history, and log structured interview rejections to update recovery roadmaps.
  - **Post+ (Cert Hub+)**: Upload certificates with **on-device visual look inspection & multi-crop QR detection**, scan QR codes via live camera or screenshot crop, verify via **QR scan, verification link, or Credential ID** (no Credential ID strictly required), or post short showcase video reels.
  - **Network & Real-Time Chat**: Search roles and members, follow profiles, rate 1–5 stars, and chat over live WebSockets (`/api/ws`) with file attachments.
  - **Profile + QR Share & Scan Spot**: Custom avatar & background cover image, application pipeline tracker, post count & expandable uploads, **Share Profile QR / Link** modal, and **QR Scan Spot** scanner (`/app/profile/:userId`).
- **Job Provider / Company (`job_provider`)**:
  - Identified across profiles, feeds, directory, and chats with a blue verification check badge (`ProviderBlueBadge`).
  - Post, edit, and close roles; inspect applicants with read-only Match % breakdowns; update hiring stages (`Quick Applied -> Shortlisted -> Interview -> Offer / Rejected`); publish teaser reels in **Studio**; view hiring funnel analytics.
  - Strictly isolated from seeker AI routes (`/api/ai/*` and `/api/certifications/*` return `403 Forbidden` on the server).

---

## Explainable Match Engine (`0–100`)

Every Match % pill opens a full component breakdown computed in [`matcher.py`](skill-reel-platform/backend/app/services/matcher.py):

$$\text{Score} = 0.50 \times \text{Hard Skills} + 0.25 \times \text{Semantic Fit} + 0.15 \times \text{Credentials} + 0.10 \times \text{Rejection Loop}$$

| Component | Weight | How It Works |
| --- | --- | --- |
| **Hard Skills** | **50%** | Required skills (`1.0×`) & preferred skills (`0.5×`) normalized via regex alias taxonomy (`k8s` -> `Kubernetes`). |
| **Semantic Vector Fit** | **25%** | Cosine similarity over 384-d vectors (`pgvector` on Postgres / JSON fallback on SQLite) built via deterministic `blake2b` hashed TF-IDF + bigrams (or remote OpenAI-compatible embeddings). |
| **Verified Credentials** | **15%** | Weighted coverage of required skills by mapped certificates: `Self-Declared (0.25×)`, `Pending Review (0.50×)`, `Verified (1.00×)`. |
| **Rejection-Loop Adjustment** | **10%** | Starts at `0.50` baseline; unresolved rejection tags cost `-0.18`, while verifying mapped certificates recovers `+0.25 × factor`. |

---

## Layered Security & Authentication

- **Gmail-Only Identity Normalization**: Validates `@gmail.com` / `@googlemail.com` accounts and prevents dot/`+alias` duplicate abuse.
- **Multi-Channel OTP & Auth**: Gmail SMTP (with App Password) or Resend email OTP, Firebase Phone SMS / Google verification (RS256 verified against Google X.509 certs), plus optional Base32 **TOTP Authenticator** (`2FA`).
- **Session & Password Hardening**: `PBKDF2-HMAC-SHA256` (240k iterations), JWT versioning (`tv`), tracked `AuthSession` revocation (`jti`), 5-attempt account lockout, sliding-window API rate limits, security audit logs, and **24-hour soft-delete recovery**.

---

## Architecture Overview

```mermaid
flowchart LR
    UI["React 18 + Vite + Tailwind (Desktop & 9:16 Mobile)"] -->|"REST JSON + Bearer JWT"| API["FastAPI + SecurityLayerMiddleware"]
    UI -->|"WebSocket"| WS["RealtimeHub (/api/ws)"]
    UI -->|"Offline fallback"| LS["localStorage Demo Engine"]
    UI -->|"On-Device Scan"| QR["certAnalyzer (jsQR + Visual Forensics)"]
    API -->|"seeker_only / provider_only RBAC"| RT["10 Domain Routers"]
    RT --> SVC["Services (matcher, embeddings, taxonomy, feedback, parser, notify)"]
    SVC -->|"SQLAlchemy 2"| DB[("PostgreSQL pgvector(384) / SQLite")]
    SVC --> MEDIA[("Local Uploads (/uploads)")]
```

---

## Quick Start (Windows)

Run directly from the repository root with the included batch scripts:

- **Full Desktop + Multi-Device LAN Mode**:
  ```bat
  run-app.bat
  ```
- **Mobile 9:16 Ratio (1080×1920 Preview) Mode**:
  ```bat
  run-mobile.bat
  ```
- **Configure Live Gmail SMTP OTP (`backend/.env`)**:
  ```bat
  setup-otp.bat
  ```

### Manual Setup (Any OS)

1. **Start Backend** (`http://127.0.0.1:8000`):
   ```bash
   cd skill-reel-platform/backend
   python -m venv .venv
   # Windows: .venv\Scripts\python.exe  |  macOS/Linux: .venv/bin/python
   .venv/Scripts/python.exe -m pip install -r requirements.txt
   .venv/Scripts/python.exe -m app.seed
   .venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```
2. **Start Frontend** (`http://127.0.0.1:5173`):
   ```bash
   cd skill-reel-platform/frontend
   npm install
   npm run dev
   ```
3. **Or Run via Docker Compose** (PostgreSQL + pgvector + Backend + Nginx Frontend):
   ```bash
   cd skill-reel-platform
   docker compose up --build
   ```

---

## Deploy to the Web (Full-Stack HTTPS)

SkillPulse runs as one unified web service (FastAPI serves `/api/*`, `/uploads/*`, `/api/ws`, and the compiled React SPA over HTTPS):

- **Vercel (1-Click Frontend / Demo Deploy)**: [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/yyyt59983-svg/SkillPulse) using [vercel.json](vercel.json) (works out-of-the-box in demo mode, or set `VITE_API_URL` in Vercel to point to your live FastAPI backend).
- **Render (1-Click Full-Stack Blueprint)**: [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/yyyt59983-svg/SkillPulse) using [render.yaml](render.yaml).
- **Railway / Any Docker Host**: Connect this repo using [Dockerfile](Dockerfile) & [railway.toml](railway.toml) (`PORT` auto-detected, health check at `/api/health`).
- **Recommended Cloud Add-ons**:
  - Set `DATABASE_URL` to a free [Neon Postgres + pgvector](https://console.neon.tech) URL for persistent cloud storage.
  - Set `SMTP_USER` / `SMTP_PASSWORD` (Gmail App Password) and `FIREBASE_*` keys in your host's environment settings for live Email + SMS OTP delivery on your public domain.

---

## Repository Structure

```text
├── run-app.bat                 # Windows launcher (backend + frontend + LAN mode)
├── run-mobile.bat              # Windows 9:16 mobile preview launcher
├── setup-otp.bat               # Interactive Gmail SMTP / OTP setup wizard
└── skill-reel-platform/
    ├── backend/
    │   ├── app/
    │   │   ├── routers/        # auth, profile, jobs, reels, ai, certifications, social, messages, directory, settings
    │   │   ├── services/       # matcher, embeddings, feedback, taxonomy, parser, notify, firebase_auth, realtime, storage
    │   │   ├── data/           # skills_taxonomy.json
    │   │   ├── models.py       # SQLAlchemy ORM + pgvector VectorType
    │   │   └── middleware.py   # Sliding-window rate limiter & security headers
    │   ├── tests/              # pytest integration & RBAC/security test suites
    │   └── requirements.txt
    ├── frontend/
    │   ├── src/
    │   │   ├── components/     # PortalShell, ReelFeed, QrToolsModal, UserProfileModal, DirectoryView, ProfileCover
    │   │   ├── pages/          # AuthPage, MessagesPage, PublicProfilePage, SettingsPage, seeker/*, provider/*
    │   │   └── lib/            # api client, offline fallback, certAnalyzer, firebase, security
    │   └── package.json
    ├── docs/                   # architecture.md, api.md, schema.sql
    └── docker-compose.yml
```

---

## Running Tests & Typechecks

```bash
# Backend pytest suite (32 passing tests across RBAC, closed-loop matching, OTP, social & cert QR verification)
cd skill-reel-platform/backend
.venv/Scripts/python.exe -m pytest -q

# Frontend TypeScript check
cd ../frontend
npm run typecheck
```

---

## Documentation

- [System Architecture](skill-reel-platform/docs/architecture.md)
- [REST & WebSocket API Reference](skill-reel-platform/docs/api.md)
- [PostgreSQL + pgvector Schema](skill-reel-platform/docs/schema.sql)
- [Full Platform Guide](skill-reel-platform/README.md)
