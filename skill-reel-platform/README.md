# SkillPulse

**Career reels meet closed-loop skill AI.** SkillPulse is a dual-portal platform: companies publish short work reels tied to open roles, and job seekers get an explainable fit score that changes when they verify credentials and log structured interview feedback.

- **Explainable fit score:** `50% Hard Skills + 25% Vector Fit + 15% Verified Credentials + 10% Rejection-Loop Adjustment`
- **Strict RBAC:** the AI Resume & Skill Gap Engine exists only in the Job Seeker portal. Provider requests to `/api/ai/*` return `403`.
- **Closed loop:** Quick Apply, provider status updates, rejection logging, certificate upload/verification, resume uploads, and profile edits all update stored scores, snapshots, and roadmaps.
- **Works offline:** SQLite fallback for the database, local embeddings (no API key), bundled demo videos, and a browser-only offline demo engine when the API cannot be reached.

Full reference: [docs/architecture.md](docs/architecture.md) · [docs/api.md](docs/api.md) · [docs/schema.sql](docs/schema.sql)

---

## 1. What is included

### Job Seeker portal (5 tabs)

| Tab | Capabilities |
| --- | --- |
| **Reels** | Reel feed ranked by live Fit %, verified recruiter badge, Like, Comment, Share, Save Interest, Quick Apply. Every Fit % pill opens the exact 50/25/15/10 breakdown. |
| **Skill AI** | Target role selector, fresh analysis, 4-part explainable breakdown with evidence, domain probability ranker, What-If skill simulator, immutable analysis history, structured rejection log, regenerated recovery roadmap, rejection history. |
| **Cert Hub+** | Upload or self-declare certificates, auto-normalize mapped skills, SHA-256 verification hash, workflow `Self-Declared 0.25× -> Pending Review 0.50× -> Verified 1.00×`, gap sync into scores, public verification page, showcase video log. |
| **Directory** | Search and filters across roles, companies, domains, high matches (75%+), verified recruiters, active reels. |
| **Profile** | LinkedIn-style profile, resume upload, skills with verified badges, certificate summary, application pipeline tracker with live Match %, edit profile modal. |

### Job Provider portal (5 tabs)

| Tab | Capabilities |
| --- | --- |
| **Reels** | Benchmark market reels by domain, views, likes, shares; see linked roles and publish teasers. No seeker fit-score AI. |
| **Jobs** | Post, edit, and close roles; required/preferred skills; applicants with **read-only Match %** and score components; pipeline status updates (`Quick Applied`, `Shortlisted`, `Interview`, `Offer`, `Rejected`). |
| **Studio** | Publish a teaser reel linked to one of the provider's jobs, by upload (MP4/WebM/MOV, up to 80 MB) or hosted URL; delete own reels. |
| **Search** | Search candidates, companies, and open roles; verified-only and active-reel filters. Candidate data is reported/verified information only. |
| **Profile** | Brand profile edit, request company verification, reel views/likes/shares, Quick Apply attribution, conversion rate, pipeline funnel, per-role performance. |

### Baseline seed

The seed creates accounts only. It does not add demo reels, demo jobs or demo companies to the directory.

- Accounts: **TechNova Labs** (verified company), **CloudForge Systems** (unverified company), **Aarav Mehta** (job seeker)
- Seeker profile: PDF resume with extracted skills, portfolio and GitHub links
- 2 certificates: Google Data Analytics (verified) and AWS Cloud Certified Practitioner (pending review, ready to verify)
- Empty at start: no jobs, no reels, no applications, no directory companies
- Reels appear only after a company posts one in **Studio**. Companies appear in the directory only after they post a role or a reel.

---

## 2. Project structure

```
skill-reel-platform/
├── backend/
│   ├── app/                     FastAPI application (routers, models, services, seed)
│   ├── seed_assets/
│   │   ├── build_sample_resume.py
│   │   └── sample_resume.pdf
│   ├── tests/test_closed_loop.py
│   ├── requirements.txt
│   ├── Dockerfile
│   └── .dockerignore
├── frontend/
│   ├── src/                     React + TypeScript app (pages, components, lib, offline engine)
│   ├── package.json
│   ├── Dockerfile
│   ├── nginx.conf
│   └── .dockerignore
├── docs/
│   ├── architecture.md
│   ├── api.md
│   └── schema.sql
├── docker-compose.yml           PostgreSQL + pgvector + backend + frontend
├── .env.example
└── README.md
```

---

## 3. Prerequisites

- **Python 3.11+** (built and tested with Python 3.12 / 3.13)
- **Node.js 20+** and npm
- **Docker** is optional (only for PostgreSQL + pgvector or full-stack Compose)

All quick-start commands below use **Git Bash on Windows**. For macOS/Linux, replace `.venv/Scripts/python.exe` with `.venv/bin/python`.

---

## 4. Quick start (SQLite, zero config)

### Step 1 — Start the backend

```bash
cd skill-reel-platform/backend
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt
.venv/Scripts/python.exe -m app.seed --reset
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

- API: `http://127.0.0.1:8000`
- Swagger: `http://127.0.0.1:8000/docs`
- Health: `http://127.0.0.1:8000/api/health`

The default database is `backend/skillpulse.db` (SQLite). Vectors are stored as JSON text and cosine similarity is computed in Python. No environment variables are required.

`python -m app.seed --reset` is idempotent and rebuilds the baseline workspace. Run it again at any time to restore the starting state.

### Step 2 — Start the frontend (second terminal)

```bash
cd skill-reel-platform/frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.

The frontend defaults to `VITE_API_URL=http://127.0.0.1:8000`. To change it, copy `frontend/.env.example` to `frontend/.env.local` and edit the value, then restart Vite.

### Step 3 — Optional configuration

The defaults work out of the box. To customize, copy `.env.example` at the project root to `.env` and edit values. The backend reads `backend/.env` first, then the root `.env`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `SECRET_KEY` | dev value | JWT signing key; change in production |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `10080` | Token lifetime (7 days) |
| `DATABASE_URL` | `sqlite:///./skillpulse.db` | SQLite path or PostgreSQL URL |
| `UPLOAD_DIR` | `backend/uploads` | Local file storage directory |
| `MAX_UPLOAD_MB` | `80` | Upload size limit |
| `CORS_ORIGINS` | localhost/127.0.0.1 5173 + 4173 | Comma-separated allowed browser origins |
| `EMBEDDING_DIM` | `384` | Vector dimension (keep 384 for `vector(384)`) |
| `EMBEDDING_API_URL` | empty | Optional OpenAI-compatible `/embeddings` endpoint; local embedder is used if empty or on failure |
| `EMBEDDING_API_KEY` | empty | Key for the optional embedding endpoint |
| `EMBEDDING_MODEL` | `text-embedding-3-small` | Model name for the optional embedding endpoint |
| `VITE_API_URL` | `http://127.0.0.1:8000` | API base used by the browser |
| `RESEND_API_KEY` | empty | Resend API key for real OTP emails (free plan: 3,000 emails/month) |
| `EMAIL_FROM` | `SkillPulse <onboarding@resend.dev>` | Sender address for OTP emails |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_FROM` | empty | Twilio credentials for real OTP SMS (trial: 100 free SMS) |
| `OTP_EXPIRE_MINUTES` | `10` | OTP lifetime |
| `OTP_RESEND_SECONDS` | `30` | Wait time before another code can be requested |
| `OTP_MAX_ATTEMPTS` | `5` | Wrong-code attempts allowed per code |
| `OTP_DEV_MODE` | `true` | When no provider is set, show the code on screen for local testing. Set `false` in production. |
| `DEFAULT_COUNTRY_CODE` | `+91` | Used to turn a 10-digit mobile number into a full number |

### Real email + mobile OTP sign-in

On the sign-in page, choose **Email & mobile OTP**. Enter the account email or mobile number. SkillPulse sends one 6-digit code to **both** the saved email and the saved mobile number. Enter the code to sign in. Codes expire in 10 minutes and work once. Codes are kept only in server memory, so they are never saved in the database. A backend restart clears any open code.

The demo accounts have saved phone numbers, so you can test with `9876543210` (Aarav) or `aarav@skillpulse.dev`. Without provider keys, the code is shown on screen in **demo mode**. To send real email and SMS:

1. Create a free Resend account at <https://resend.com/signup>, create an API key, and set `RESEND_API_KEY` in `backend/.env`. You can send from `onboarding@resend.dev` to your own signup email right away. Add and verify your domain to email any address.
2. Create a Twilio trial at <https://www.twilio.com/try-twilio>, get the Account SID, Auth Token and a trial phone number, then set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM`. On a trial, verify the recipient number in the Twilio console first.
3. Set `OTP_DEV_MODE=false` and restart the backend.

### Free hosted database (Neon Postgres + pgvector)

The project already supports PostgreSQL with pgvector. For a free hosted database, create a Neon project at <https://console.neon.tech/signup> (free plan, no credit card, pgvector included) and set `DATABASE_URL` in `backend/.env` to the Neon connection string, for example `postgresql://USER:PASSWORD@HOST/neondb?sslmode=require`. Then run `.venv/Scripts/python.exe -m app.seed --reset` once and restart the backend. Without `DATABASE_URL`, the app uses local SQLite and all features still work.

---

## 5. Demo accounts

All demo accounts use the password **`demo1234`**.

| Role | Name | Email | Notes |
| --- | --- | --- | --- |
| Job Seeker | Aarav Mehta | `aarav@skillpulse.dev` | PDF resume and 2 certificates; no applications yet |
| Job Provider | TechNova Labs (Verified) | `recruiter@technova.dev` | No roles or reels yet; can post both |
| Job Provider | CloudForge Systems (Unverified) | `talent@cloudforge.dev` | No roles or reels yet; can request verification |

The login page has one-click demo buttons for these accounts. You can also register a new seeker or provider from the "Create account" tab.

---

## 6. Guided closed-loop demo

1. Sign in as **TechNova Labs (Provider)**. The Reels tab is empty and the Directory shows no companies.
2. Open **Jobs -> Post a role** and publish a role (for example Junior Data Analyst, required skills SQL, Python, Excel, Power BI, Statistics).
3. Open **Studio**, link the teaser to that role, add a caption and upload a short video or paste a video URL. Publish the reel.
4. Sign in as **Aarav Mehta (Seeker)**. The Reels tab now shows the company reel with a ranked fit pill. Open the fit pill to see the 50 / 25 / 15 / 10 breakdown.
5. Press **Quick Apply**. Open **Profile** to see the application in the tracker. The **Directory** now lists TechNova Labs and the open role.
6. Open **Skill AI**. Check the domain ranker, the What-If simulator and the analysis history. Log a rejection with a structured tag such as `Cloud`.
7. Open **Cert Hub+** and press **Verify credential** on the pending AWS Certified Cloud Practitioner. The toast reports the new `1.00×` weight and refreshed snapshots. Upload a certificate mapped to a tagged skill to see the feedback score recover and the roadmap update.
8. Sign in as **TechNova Labs (Provider)** again. Open **Jobs -> View applicants** to see the read-only Match % and score components. Change the pipeline status to `Interview` or `Rejected`.
9. Try `GET /api/ai/history` with the provider token: the API returns **403**. The provider UI has no AI analyzer, What-If, roadmap, or Cert Hub+ controls.
10. Sign in as **CloudForge Systems (Unverified)** and open **Profile** to request company verification; its badge updates to Verified company.

---

## 7. Tests and checks

### Backend integration tests

```bash
cd skill-reel-platform/backend
.venv/Scripts/python.exe -m pytest -q
```

`tests/test_closed_loop.py` uses isolated temporary SQLite storage and upload directories. It covers seeding, RBAC 403s, taxonomy aliases and weights, reel interactions and Quick Apply, What-If, domain ranker/cold start, rejection logging, certificate upload/sync/verification recovery, resume upload, provider job/studio/applicant/verification flows, showcase log, and profile updates. Result at the time of writing: **10 passed**.

### Frontend typecheck and production build

```bash
cd skill-reel-platform/frontend
npm run typecheck
npm run build
```

`npm run build` runs `tsc --noEmit` and Vite. Output goes to `frontend/dist`.

### API smoke checks

Run these from `skill-reel-platform/backend` with the backend running and `PY` pointing at your venv Python (shown for Git Bash on Windows):

```bash
BASE=http://127.0.0.1:8000
PY=.venv/Scripts/python.exe

echo "1) Health"
curl -s "$BASE/api/health"; echo

echo "2) Provider login, post a role, publish a reel"
PROVIDER_TOKEN=$(curl -s -X POST "$BASE/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"recruiter@technova.dev","password":"demo1234"}' \
  | "$PY" -c "import sys,json;print(json.load(sys.stdin)['access_token'])")
JOB_ID=$(curl -s -X POST "$BASE/api/jobs" \
  -H "Authorization: Bearer $PROVIDER_TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"Junior Data Analyst","description":"SQL, Python and Power BI for retail data.","domain_tag":"Data Analysis","required_skills":["SQL","Python","Excel","Power BI","Statistics"],"preferred_skills":["PostgreSQL","Communication"],"experience_level":"Entry level","location":"Remote","employment_type":"Full-time"}' \
  | "$PY" -c "import sys,json;print(json.load(sys.stdin)['id'])")
curl -s -X POST "$BASE/api/reels" -H "Authorization: Bearer $PROVIDER_TOKEN" \
  -F "linked_job_id=$JOB_ID" \
  -F "caption=Meet the data team hiring a Junior Data Analyst." \
  -F "domain_tag=Data Analysis" \
  -F "video_url=https://example.com/demo/data.mp4" \
  | "$PY" -c "import sys,json;r=json.load(sys.stdin);print('reel', r['id'], 'linked to job', r['linked_job_id'])"

echo "3) Seeker login, ranked reels, Quick Apply, latest analysis + What-If"
SEEKER_TOKEN=$(curl -s -X POST "$BASE/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"aarav@skillpulse.dev","password":"demo1234"}' \
  | "$PY" -c "import sys,json;print(json.load(sys.stdin)['access_token'])")
curl -s "$BASE/api/reels" -H "Authorization: Bearer $SEEKER_TOKEN" \
  | "$PY" -c "import sys,json;d=json.load(sys.stdin);print([(r['linked_job']['title'], round(r['match_score'],1)) for r in d['items']])"
curl -s -X POST "$BASE/api/jobs/$JOB_ID/apply" -H "Authorization: Bearer $SEEKER_TOKEN" \
  | "$PY" -c "import sys,json;d=json.load(sys.stdin);print('applied', round(d['application']['match_score'],1))"
curl -s "$BASE/api/ai/latest?job_id=$JOB_ID" -H "Authorization: Bearer $SEEKER_TOKEN" \
  | "$PY" -c "import sys,json;a=json.load(sys.stdin)['analysis'];print(a['job_title'], a['match_score'], a['trigger'])"
curl -s -X POST "$BASE/api/ai/what-if" -H "Authorization: Bearer $SEEKER_TOKEN" \
  -H "Content-Type: application/json" -d "{\"job_id\":$JOB_ID,\"extra_skills\":[\"PostgreSQL\",\"Communication\"]}" \
  | "$PY" -c "import sys,json;d=json.load(sys.stdin);print('delta', d['delta'], 'persisted', d['persisted'])"

echo "4) Provider RBAC 403 on seeker AI"
curl -s -o /dev/null -w "provider /api/ai/history -> %{http_code}\n" \
  "$BASE/api/ai/history" -H "Authorization: Bearer $PROVIDER_TOKEN"

echo "5) Provider applicants (read-only scores)"
curl -s "$BASE/api/jobs/$JOB_ID/applicants" -H "Authorization: Bearer $PROVIDER_TOKEN" \
  | "$PY" -c "import sys,json;d=json.load(sys.stdin);print([(a['candidate']['name'], round(a['match_score'],1), a['read_only_breakdown']) for a in d['applicants']])"

echo "6) Certificate upload syncs scores (multipart)"
curl -s -X POST "$BASE/api/certifications" -H "Authorization: Bearer $SEEKER_TOKEN" \
  -F "title=Demo Kubernetes Fundamentals" \
  -F "issuer=Demo Academy" \
  -F "credential_id=DEMO-K8S-001" \
  -F "declaration_type=upload" \
  -F "mapped_skills=Kubernetes" \
  | "$PY" -c "import sys,json;d=json.load(sys.stdin);print(d['message'], len(d['sync']['new_analyses']), 'snapshots refreshed')"
```

Expected: health `ok`, the newly published reel appears in the seeker feed with a fit score, provider history call prints `403`, applicants return read-only component totals, and the uploaded certificate returns a `pending_review` message with refreshed snapshot count. (To keep the baseline state afterwards, run `python -m app.seed --reset`.)

If you use Python command `python` instead of `.venv/Scripts/python.exe`, set `PY` to that executable.

---

## 8. PostgreSQL 16 + pgvector

Two supported paths:

### A. Full stack with Docker Compose

From `skill-reel-platform/`:

```bash
docker compose up --build
```

| Service | URL / Port | Notes |
| --- | --- | --- |
| `db` | `localhost:5432` | `pgvector/pgvector:pg16`, database/user/password `skillpulse` |
| `backend` | `http://127.0.0.1:8000` | Runs `python -m app.seed` then uvicorn; stores uploads in the `skillpulse_uploads` volume |
| `frontend` | `http://127.0.0.1:5173` | Nginx serving the built SPA, built with `VITE_API_URL=http://localhost:8000` |

Stop with `docker compose down`. Add `-v` only if you also want to delete the database and upload volumes.

### B. Local Python backend against Dockerized PostgreSQL

```bash
cd skill-reel-platform
docker compose up -d db
```

Then set `DATABASE_URL` in the root `.env`:

```dotenv
DATABASE_URL=postgresql+psycopg2://skillpulse:skillpulse@127.0.0.1:5432/skillpulse
```

Start the backend normally:

```bash
cd backend
.venv/Scripts/python.exe -m app.seed --reset
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

On startup the backend runs `CREATE EXTENSION IF NOT EXISTS vector` and creates the tables. `/api/health` reports `"database": "postgresql"` and `"vector_mode": "pgvector"`. `docs/schema.sql` is the matching manual DDL if you prefer to create the schema yourself with `psql`.

> Docker is not required for the default SQLite quick start. The Docker files and Compose stack are provided for PostgreSQL/pgvector and containerized runs.

---

## 9. Offline demo mode

If the API is unreachable (for example the backend is stopped), the top bar badge switches from **Live** to **Offline demo**. The frontend then serves the same main flows from a localStorage engine (`src/lib/offline.ts`) with the same baseline accounts and no pre-filled reels, jobs or directory companies. It activates only on network failure, not on HTTP errors, so real API validation messages stay visible while the API is online.

To return to live mode, start the backend and reload the page.

---

## 10. How scoring and closed-loop updates work

```
total = 0.50 * hard_skills
      + 0.25 * semantic_vector_fit
      + 0.15 * verified_credentials
      + 0.10 * rejection_loop_adjustment
```

- **Hard skills:** required skills at `1.0×`, preferred at `0.5×`, normalized with aliases (`k8s -> Kubernetes`, `postgres -> PostgreSQL`).
- **Vector fit:** cosine similarity of seeker and job embeddings, clamped to `[0, 1]`.
- **Credentials:** each mapped certificate covers skills with factor `self_declared=0.25`, `pending_review=0.50`, `verified=1.00`.
- **Rejection loop:** starts neutral at `0.5`; each unresolved relevant rejection tag gives `-0.18`; a mapped certificate recovers `+0.25 × status_factor` for that tag.

Closed-loop events that write new snapshots and refresh stored scores:

| Event | Trigger label |
| --- | --- |
| Manual analysis | `manual` |
| Quick Apply from reel or job | `quick_apply` |
| Certificate upload or self-declaration | `certificate_sync` |
| Certificate verified | `certificate_verified` |
| Resume upload | `resume_upload` |
| Rejection logged | `rejection_feedback` |
| Skills or interests changed on profile | `profile_update` |

See [docs/architecture.md](docs/architecture.md) for the full lifecycle and RBAC matrix.

---

## 11. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `python: command not found` | Install Python 3.11+ and reopen the terminal (Windows: check "Add Python to PATH"). |
| Port 8000 or 5173 already in use | Stop the other process, or start uvicorn with another `--port` and update `VITE_API_URL`. |
| Header shows **Offline demo** unexpectedly | Confirm the backend is running and `http://127.0.0.1:8000/api/health` responds. Check `VITE_API_URL` and `CORS_ORIGINS`. |
| Login fails with demo accounts | Re-run `.venv/Scripts/python.exe -m app.seed --reset`. |
| Reels or companies list is empty | Expected on a fresh seed. Sign in as a company account, post a role in Jobs, then publish a reel in Studio. Companies appear in Directory after they post a role or reel. |
| Profile photo upload fails | Use a PNG, JPG or WebP file up to 2 MB. |
| PostgreSQL container fails to start | Confirm port 5432 is free, or change the host port mapping in `docker-compose.yml`. |
| Want the pristine demo again | Stop the backend, run `python -m app.seed --reset`, restart. |

---

## 12. Scope notes

- Certificate verification, credential-ID checks, and company verification are demo quality gates; no external issuer or business registry API is called.
- Embeddings default to a deterministic local 384-dimensional hashed TF-IDF embedder. Set `EMBEDDING_API_URL` to use an OpenAI-compatible embeddings endpoint; failures fall back locally.
- Uploaded files stay on local disk under `uploads/`. For production, move them to object storage and add malware scanning.
- The offline demo engine is a client-side mirror for demonstration; it does not sync back to the server.
