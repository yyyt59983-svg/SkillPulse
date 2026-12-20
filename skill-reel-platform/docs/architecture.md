# SkillPulse Architecture

SkillPulse is a dual-portal career platform. Companies publish short work reels tied to open roles. Job seekers watch those reels, get an explainable fit score, and improve that score through verified credentials and structured interview feedback.

## 1. System overview

```
┌──────────────────────────────┐        ┌──────────────────────────────┐
│  Job Seeker portal (React)   │        │  Job Provider portal (React) │
│  Reels · Skill AI · Cert Hub+│        │  Reels · Jobs · Studio ·     │
│  Directory · Profile         │        │  Search · Profile            │
└──────────────┬───────────────┘        └──────────────┬───────────────┘
               │  REST / JSON + Bearer JWT             │
               └───────────────────┬───────────────────┘
                                   ▼
                    ┌─────────────────────────────┐
                    │  FastAPI backend (/api)     │
                    │  RBAC · validation · uploads│
                    ├─────────────────────────────┤
                    │  Services                   │
                    │  taxonomy · matcher         │
                    │  feedback · embeddings      │
                    │  parser · storage           │
                    ├─────────────────────────────┤
                    │  SQLAlchemy 2 ORM           │
                    └──────────────┬──────────────┘
                                   ▼
                 ┌─────────────────────────────────────┐
                 │ PostgreSQL 16 + pgvector (vector(384))│
                 │ or SQLite (vectors stored as JSON)   │
                 └─────────────────────────────────────┘
```

- **Frontend:** Vite 5, React 18, TypeScript 5.6, Tailwind CSS 3, React Router 6, lucide-react. One shell (`PortalShell.tsx`) switches its five-tab navigation by role.
- **Backend:** FastAPI 0.115, SQLAlchemy 2.0, Pydantic v2, PyJWT HS256, PBKDF2-SHA256 password hashing.
- **Storage:** Database rows plus local files under `backend/uploads/{resumes,certificates,reels,showcase,demo}` served at `/uploads/*`.
- **Offline demo:** If the API is unreachable (network error, not an HTTP error), the frontend switches to a `localStorage` engine in `src/lib/offline.ts` that mirrors the same flows for demos without a backend.

## 2. Portals and navigation

| Portal | Five tabs | Core capabilities |
| --- | --- | --- |
| Job Seeker (`job_seeker`) | Reels, Skill AI, Cert Hub+, Directory, Profile | Fit % pills on reels, verified recruiter badges, like/comment/share/interest, Quick Apply, 4-part score breakdown, domain ranker, What-If simulator, analysis history, rejection log + roadmap, certificate upload/verify, directory search, LinkedIn-style profile + pipeline tracker |
| Job Provider (`job_provider`) | Reels, Jobs, Studio, Search, Profile | Market benchmarking reels (no fit-score AI), post/edit/close roles, applicant list with read-only Match %, pipeline status updates, teaser reel publishing linked to `job_id`, talent/company/role search, verification + analytics |

The provider portal has **no** AI Resume & Skill Gap Engine, What-If simulator, domain ranker, or roadmap controls. This is enforced in the API, not only hidden in the UI.

## 3. Strict RBAC

Authentication uses bearer JWTs (`sub` = user id, `role` claim). `backend/app/deps.py` exposes `get_current_user`, `seeker_only`, and `provider_only`.

| Capability | Seeker | Provider | Unauthenticated |
| --- | --- | --- | --- |
| `/api/ai/*` (analysis, resume, ranker, What-If, rejections, roadmap) | Yes | **403** | 401 |
| Cert Hub+ (`/api/certifications/*`, showcase) | Yes | **403** | 401 |
| `/api/jobs` read, `/api/reels` read + interactions | Yes | Yes | 401 |
| `/api/jobs` create/edit/close, applicants, status updates | **403** | Own jobs only | 401 |
| Reel Studio publish/delete | **403** | Own reels only | 401 |
| Provider analytics and company verification | **403** | Yes | 401 |
| Directory candidate list | Not returned by API | Yes | 401 |
| Public certificate verification (`/api/verify/{hash}`) | n/a | n/a | Yes |

Additional ownership checks apply: providers can only edit their own jobs, view applicants for their own jobs, publish reels for their own jobs, and delete their own reels. Seekers only see and mutate their own certificates, analyses, rejections, applications, and showcase entries.

## 4. Explainable matching engine

Implemented in `backend/app/services/matcher.py`. Every score is out of 100 and sums four weighted parts:

| Component | Weight | Points | How it is computed |
| --- | --- | --- | --- |
| Hard skills | 50% | 50 | Required skills count at `1.0×`; preferred skills count at `0.5×`. Seeker evidence combines claimed skills, resume/headline/bio extraction, and certificate-mapped skills. Full coverage = 1.0. |
| Semantic / vector fit | 25% | 25 | Cosine similarity between the seeker vector and job vector, clamped to `[0, 1]`. |
| Verified credentials | 15% | 15 | Coverage of required + preferred skills by certificates mapped to those skills. Status factor: `self_declared = 0.25`, `pending_review = 0.50`, `verified = 1.00`. |
| Rejection-loop adjustment | 10% | 10 | Starts at neutral baseline `0.5`. Each unresolved rejection tag relevant to the job costs `-0.18`. A certificate mapped to a relevant skill recovers `+0.25 × status_factor` for that tag. Final component is clamped to `[0, 1]`. |

```
total = 0.50 * hard_skills
      + 0.25 * semantic
      + 0.15 * verified_credentials
      + 0.10 * rejection_loop
```

**Taxonomy and aliases:** `backend/app/data/skills_taxonomy.json` defines domains, canonical skills, and aliases (for example `k8s -> Kubernetes`, `postgres -> PostgreSQL`). Inputs are normalized through `services/taxonomy.py` before scoring.

**Cold start:** New seekers with no resume or skills still get a vector and domain ranking from their Interest Matrix, degree, college, and headline. Ranking uses a softmax over 55% skill overlap, 25% interest match, and 20% vector similarity.

**Embeddings:** Default is a deterministic local hashed TF-IDF-style 384-dimensional embedder (no network). If `EMBEDDING_API_URL` is set, the backend requests OpenAI-compatible embeddings and falls back to the local embedder on failure. `VectorType` maps to PostgreSQL `vector(384)` via pgvector and to JSON text on SQLite.

**What-If simulator:** Recomputes a score with hypothetical extra skills and returns `before`, `after`, and `delta`. It is explicitly non-persistent (`persisted: false`).

## 5. Closed-loop feedback lifecycle

1. **Quick Apply** creates an `Application` with a stored `match_score` and `score_breakdown_json`, and writes an immutable `analysis_history` snapshot with trigger `quick_apply`.
2. **Provider moves pipeline status** through `quick_applied -> shortlisted -> interview -> offer / rejected`. Match % stays read-only.
3. **Seeker logs a rejection** with structured tags from `DSA, System Design, Cloud, Communication, SQL` and optional notes. The system:
   - sets the application status to `rejected`;
   - stores a `rejection_logs` row with tag impact explanations and the regenerated roadmap;
   - creates a new `analysis_history` snapshot with trigger `rejection_feedback`;
   - recalculates every stored application for that seeker.
4. **Seeker uploads a certificate** and maps it to skills. Mapped skills sync immediately into skill evidence (gap sync), the credential weight depends on status, and stored applications/snapshots refresh through `sync_after_closed_loop_event`.
5. **Seeker verifies a certificate** (requires a credential ID; demo verification gate). Status becomes `verified` with factor `1.00`, recovery unlocks in the feedback component, and stored applications plus tracked-job snapshots are recalculated (`certificate_verified`).
6. **Seeker uploads a resume or edits skills/interests.** Text is parsed (PDF/DOCX/TXT/MD), skills are extracted, the profile vector is rebuilt, and tracked-job scores refresh.

Every step is persisted, so the Reels feed, Directory, Skill AI history, Cert Hub+, and Profile pipeline all read the same updated scores.

## 6. Backend module map

```
backend/app/
├── main.py              FastAPI app, CORS, /uploads mount, /api/health, /api/meta
├── config.py            Pydantic settings from backend/.env and root .env
├── database.py          Engine, session factory, SQLite FK pragma, pgvector bootstrap
├── models.py            12 SQLAlchemy tables and VectorType
├── schemas.py           Pydantic request models
├── serializers.py       API response shapes
├── security.py          PBKDF2 password hashing, JWT encode/decode, SHA-256 hashes
├── deps.py              Bearer auth and role dependencies (RBAC)
├── seed.py              Idempotent baseline seed (accounts only)
├── data/skills_taxonomy.json
├── services/
│   ├── taxonomy.py      Normalization, aliases, skill extraction, tag relevance
│   ├── embeddings.py    Local hashed embedder + optional remote embedder
│   ├── parser.py        Resume text extraction (PDF, DOCX, TXT, MD)
│   ├── matcher.py       50/25/15/10 scoring, roadmap, domain ranker
│   ├── feedback.py      Snapshots, application refresh, closed-loop sync
│   └── storage.py       Safe upload handling and local file saving
└── routers/
    ├── auth.py          Register, login, me
    ├── profile.py       Profile update, avatar upload, provider verify, provider analytics
    ├── jobs.py          Jobs, applicants, pipeline status, apply, my applications
    ├── reels.py         Feed, studio publish/delete, interactions, Quick Apply
    ├── ai.py            Seeker-only Skill AI endpoints
    ├── certifications.py Cert Hub+, showcase log, public hash verification
    └── directory.py     Role-aware directory/search
```

## 7. Frontend module map

```
frontend/src/
├── main.tsx, App.tsx        Entry and routes (/, /app/*)
├── types.ts                 Shared TypeScript API types
├── context/AuthContext.tsx  Session, mode (live/offline), login/register/logout
├── lib/
│   ├── api.ts               Typed API client with offline fallback
│   ├── offline.ts           localStorage demo engine mirroring core flows
│   ├── errors.ts, format.ts Helpers (ApiError, dates, numbers, domain colors)
├── components/
│   ├── PortalShell.tsx      Top bar, desktop sidebar, mobile bottom navigation, routes
│   ├── ReelFeed.tsx         Shared reel feed with interactions and Fit % pill
│   ├── DirectoryView.tsx    Seeker directory and provider search views
│   └── ui.tsx               Logo, badges, pills, Modal, ScoreBreakdown, Roadmap...
└── pages/
    ├── AuthPage.tsx         Sign in, register, seeker/provider onboarding, demos
    ├── seeker/              ReelsPage, SkillAIPage, CertHubPage, DirectoryPage, SeekerProfilePage
    └── provider/            ReelsPage, JobsPage, StudioPage, SearchPage, ProfilePage
```

The responsive shell uses a compact top bar, a left sidebar on large screens, and a five-tab bottom navigation on small screens. Each page starts with a compact page header instead of marketing copy.

## 8. Data and seed

`python -m app.seed --reset` rebuilds the baseline workspace:

- **2 company accounts:** TechNova Labs (verified) and CloudForge Systems (unverified), each with a provider login.
- **1 seeker:** Aarav Mehta, with a generated PDF resume in `backend/seed_assets/sample_resume.pdf` and extracted skills.
- **2 certificates:** Google Data Analytics (verified) and AWS Certified Cloud Practitioner (pending review, credential ID present so it can be verified).
- **No demo jobs, reels, applications or directory companies.** A company posts roles in Jobs and publishes reels in Studio. The Reels feed and the Directory companies list stay empty until a company shares a role or reel.

## 9. Design decisions and limits

- **SQLite by default** makes local startup zero-dependency; PostgreSQL + pgvector is supported through `DATABASE_URL` and Docker Compose. On SQLite, cosine similarity is computed in Python over stored JSON vectors.
- **Certificate verification and company verification are demo quality gates.** A credential ID is required for certificate verification; no external issuer API is called.
- **Reels video storage is local by default.** Published videos, resumes, and certificate files stay on disk under `uploads/`; URLs can also point to hosted videos.
- **JWT is stored in `localStorage`** for the demo client (`skillpulse_token`). Production deployments should review token storage, HTTPS, secret rotation, and upload scanning.
- **Offline fallback is intentionally a demo mirror, not a sync engine.** It activates only when the API cannot be reached and keeps its own state in `localStorage`.
