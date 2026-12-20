# SkillPulse API Reference

Base URL (local): `http://127.0.0.1:8000`  
Interactive Swagger UI: `http://127.0.0.1:8000/docs`  
OpenAPI JSON: `http://127.0.0.1:8000/openapi.json`

## Conventions

- JSON request/response unless marked **multipart/form-data**.
- Protected endpoints need `Authorization: Bearer <access_token>`.
- Roles: `job_seeker`, `job_provider`.
- `401` = missing or invalid token. `403` = authenticated but wrong role or not the owner. `404` = missing row. `409` = duplicate account. `422` = validation error.
- Dates are ISO 8601 UTC strings.
- Files are stored under `uploads/` and returned as `/uploads/<folder>/<file>`. Fetch them from the API origin (for example `http://127.0.0.1:8000/uploads/demo/data_pipeline.mp4`).

### Role legend

| Symbol | Meaning |
| --- | --- |
| Public | No token required |
| Any auth | Seeker or provider token |
| Seeker | `job_seeker` only; provider gets **403** |
| Provider | `job_provider` only; seeker gets **403** |
| Provider owner | Provider must own the job, reel, or application |

---

## 1. Meta and health

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| GET | `/` | Public | API name, version, links to docs/health/meta |
| GET | `/api/health` | Public | `status`, `database` (`sqlite` or `postgresql`), `vector_mode` (`pgvector` or `sqlite-json-fallback`), `embedding_mode`, `embedding_dim` |
| GET | `/api/meta` | Public | Domains, skill catalog, rejection tags, application statuses, certificate statuses, scoring weights/formula, demo accounts |
| GET | `/docs` | Public | Swagger UI |

Example health response:

```json
{
  "status": "ok",
  "database": "sqlite",
  "vector_mode": "sqlite-json-fallback",
  "embedding_mode": "local-hash-tfidf",
  "embedding_dim": 384
}
```

---

## 2. Authentication and onboarding

### `POST /api/auth/register` — Public — `201`

Request body (JSON):

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `role` | `job_seeker` \| `job_provider` | Yes | Selects the portal |
| `name` | string (2–120) | Yes | Full name or contact name |
| `email` | email | Yes | Must be unique; stored lowercase |
| `password` | string (8–128) | Yes | Hashed with PBKDF2-SHA256 |
| `phone`, `avatar_url`, `headline`, `bio` | string | No | Common profile fields |
| `interests` | string[] | No | Interest Matrix domains from `/api/meta` |
| `college`, `degree` | string | Seeker: Yes | Required for job seekers |
| `grad_year` | int 1950–2100 | No | Seeker |
| `portfolio_url`, `github_url` | string | No | Seeker |
| `company_name` | string | Provider: Yes | Required for providers |
| `industry`, `website_url`, `company_size`, `location` | string | No | Provider |

Returns `{ "access_token": "...", "token_type": "bearer", "user": { ... } }`.
Cold-start seekers get a profile vector from interests, degree, college, and headline.

### `POST /api/auth/login` — Public

Body: `{ "email": "...", "password": "..." }`  
Returns the same auth shape. Wrong credentials return `401`.

### `GET /api/auth/me` — Any auth

Returns the current user with `seeker_profile` or `provider_profile`, `interests`, and role.

---

## 3. Profiles

### `GET /api/profile/me` — Any auth

Same shape as `/api/auth/me`.

### `PATCH /api/profile/me` — Any auth

Partial JSON update. Only the fields for the caller's role are applied.

- Common: `name`, `phone`, `avatar_url`, `headline`, `bio`, `interests[]`
- Seeker: `college`, `degree`, `grad_year`, `portfolio_url`, `github_url`, `skills[]`
- Provider: `company_name`, `industry`, `website_url`, `company_size`, `location`

When a seeker changes `skills` or `interests`, the profile vector is rebuilt and tracked job analyses/applications are refreshed (snapshot trigger `profile_update`).

### `POST /api/profile/provider/verify` — Provider

Demo business verification gate. Requires a company name. Sets `is_verified=true`, `verified_at=now`. Returns `{ "verified": true, "user": {...} }`.

### `GET /api/profile/provider/analytics` — Provider

Returns:

- `totals`: reels, jobs, open_jobs, views, likes, comments, shares, quick_applies, conversion_pct, applicants, avg_engagement_pct
- `funnel`: counts by application stage
- `reels[]`: per-reel views/likes/comments/shares/quick_applies/conversion_pct
- `jobs[]`: per-role stages and `avg_match_score`

---

## 4. Jobs and applications

### `GET /api/jobs` — Any auth

Query parameters:

| Parameter | Default | Notes |
| --- | --- | --- |
| `q` | `""` | Text search across title, description, domain, skills, company |
| `domain` | `""` | Exact domain tag |
| `provider_id` | none | Filter to one company |
| `mine` | `false` | Provider only: own jobs including closed unless `active_only=false`. Seeker with `mine=true` gets **403** |
| `active_only` | `true` | Exclude closed roles |
| `sort` | `match` | For seekers, `match` sorts by live `match_score` descending |

Seeker responses include `match_score` and `match_breakdown`. Provider responses do not include seeker scores.

### `POST /api/jobs` — Provider — `201`

```json
{
  "title": "Platform Engineer",
  "description": "Operate our internal developer platform.",
  "domain_tag": "Cloud/DevOps",
  "required_skills": ["Linux", "Docker", "k8s"],
  "preferred_skills": ["Terraform", "postgres"],
  "experience_level": "Entry to Mid level",
  "location": "Remote",
  "employment_type": "Full-time"
}
```

Skills are normalized through the taxonomy (`k8s -> Kubernetes`, `postgres -> PostgreSQL`). The job vector is generated immediately. At least one valid required skill is needed (otherwise `422`).

### `GET /api/jobs/{job_id}` — Any auth

Returns the job with company info. Seekers also get their live `match_score` and `match_breakdown`.

### `PATCH /api/jobs/{job_id}` — Provider owner

Partial update of any job field plus `is_active`. Changing skills or text rebuilds the job vector and recalculates every stored applicant score for that job.

### `DELETE /api/jobs/{job_id}` — Provider owner

Soft-closes the role (`is_active=false`). Returns `{ "closed": true, "job_id": 1 }`.

### `GET /api/jobs/{job_id}/applicants` — Provider owner

Returns `{ "job": {...}, "applicants": [...], "total": n, "note": "..." }`.

Each applicant includes the seeker `candidate` summary, a **read-only** `match_score`, `score_breakdown_json`, and `read_only_breakdown` with weighted points for `hard_skills`, `semantic`, `credentials`, `rejection_loop`. There are no AI analysis, roadmap, or What-If controls in this response or portal.

### `PATCH /api/jobs/{job_id}/applicants/{application_id}` — Provider owner

Body: `{ "status": "shortlisted" }`  
Allowed statuses: `quick_applied`, `shortlisted`, `interview`, `offer`, `rejected`.  
Changing to `rejected` prompts the seeker to log structured feedback in the UI. The provider cannot edit Match %.

### `POST /api/jobs/{job_id}/apply` — Seeker

Creates an application with status `quick_applied`, stores the current match score and breakdown, and writes a `quick_apply` analysis snapshot. If an application already exists, returns it with `"already_applied": true`. Closed roles return `400`.

### `GET /api/applications/me` — Seeker

Returns the seeker's applications newest-first with job, score breakdown, `rejection_logged`, and `latest_rejection` when present, plus the current `profile`.

---

## 5. Career reels

### `GET /api/reels?domain=&limit=30` — Any auth

Returns `{ "items": [...], "total": n, "role_context": "job_seeker" | "job_provider" }`.

Reel fields include company, `is_verified_recruiter`, linked job, caption, video URL, counts, comments, and viewer flags (`liked`, `saved_interest`). For seekers, each reel also includes:

- `match_score` and `match_breakdown` for the linked job, computed at read time;
- `application` when the seeker has already applied.

Seeker ordering: fit score + `4.0` bonus for reels in the seeker's Interest Matrix + `1.0` bonus for verified recruiters. Providers see newest-first benchmarking data with no seeker fit controls.

### `POST /api/reels` — Provider — `201` — multipart/form-data

| Field | Required | Notes |
| --- | --- | --- |
| `linked_job_id` | Yes | Must be a job owned by the provider, otherwise `404` |
| `caption` | Yes | At least 4 characters |
| `domain_tag` | No | Defaults to the linked job's domain |
| `video_url` | Conditional | Hosted video URL |
| `file` | Conditional | MP4, WebM, MOV, M4V up to `MAX_UPLOAD_MB` |

Provide `video_url` or `file`. The reel gets a verified/unverified company badge from the provider profile.

### `DELETE /api/reels/{reel_id}` — Provider owner

Deletes the reel, its interactions, and clears `source_reel_id` on related applications.

### Interactions — Any auth

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| POST | `/api/reels/{id}/like` | none | Toggle like: `{ reel_id, liked, likes_count }` |
| POST | `/api/reels/{id}/interest` | none | Toggle saved interest: `{ reel_id, saved_interest }` |
| POST | `/api/reels/{id}/comments` | `{ "text": "..." }` | `201`: `{ reel_id, comments[], comments_count }` (newest first, includes `author_name`) |
| POST | `/api/reels/{id}/share` | none | Increments shares: `{ reel_id, shares_count, share_path }` |
| POST | `/api/reels/{id}/view` | none | Increments views: `{ reel_id, views_count }` |

### `POST /api/reels/{reel_id}/apply` — Seeker

Quick Apply from a reel. Applies to `linked_job_id`, stores `source_reel_id`, computes the match, writes a `quick_apply` snapshot, and returns `{ application, already_applied }`. If the reel has no job (`400`), job is closed (`400`), or already applied (`already_applied: true`).

---

## 6. Seeker Skill AI engine (seeker-only RBAC)

**Every `/api/ai/*` endpoint requires `job_seeker`.** A provider token gets:

```json
{
  "detail": "Access denied. This action requires role: job_seeker. Your role is: job_provider."
}
```

with HTTP status **403**.

### `GET /api/ai/history?job_id=&limit=30` — Seeker

Returns `{ items: [...], total }`. Each item is an immutable snapshot with trigger, match score, component scores, matched/missing skills, full score breakdown, recommendations, formula/weights, vector source, and timestamps. Common triggers: `manual`, `quick_apply`, `rejection_feedback`, `certificate_sync`, `certificate_verified`, `resume_upload`, `profile_update`.

### `GET /api/ai/latest?job_id=` — Seeker

Latest snapshot for the given job, or the latest overall. Returns `{ "analysis": {...} | null }`.

### `POST /api/ai/analyze` — Seeker

Body: `{ "job_id": 1 }`  
Writes a new snapshot with trigger `manual`. Returns `{ "analysis": {...} }`.

### `POST /api/ai/resume` — Seeker — multipart/form-data

| Field | Required | Notes |
| --- | --- | --- |
| `file` | Yes | PDF, DOCX, TXT, or MD |
| `job_id` | No | Target role for immediate analysis |

Extracts text and skills, saves the file, merges parsed skills into the seeker profile, rebuilds the vector, refreshes tracked jobs (or the specified `job_id`), and returns `{ filename, resume_url, resume_preview, parsed_skills, all_skills, sync, analysis, user }`.

### `GET /api/ai/domain-ranker` — Seeker

Returns domain probabilities from a softmax over skill overlap (55%), Interest Matrix (25%), and vector similarity (20%), plus `cold_start` flags and evidence. Cold-start users still receive a ranking from interests/degree.

### `POST /api/ai/what-if` — Seeker

Body: `{ "job_id": 2, "extra_skills": ["Kubernetes", "Terraform"] }`  
Returns `{ job_id, job_title, extra_skills, before: { total, breakdown }, after: { total, breakdown }, delta, persisted: false }`. Nothing is saved.

### `POST /api/ai/rejections` — Seeker — `201`

Body:

```json
{
  "application_id": 3,
  "job_id": null,
  "company_name": "CloudForge Systems",
  "tags": ["Cloud"],
  "notes": "Could not explain pod recovery during node failure."
}
```

Provide `application_id` or `job_id`. `tags` must include at least one valid tag from `/api/meta` (`DSA`, `System Design`, `Cloud`, `Communication`, `SQL`; matching is case-insensitive).

Effects:

1. Marks the application `rejected` when `application_id` matches one of the seeker's applications.
2. Inserts a `rejection_logs` row with `weight_adjustments_json` (baseline, raw delta, effective adjustment, weighted points, tag impacts, penalties, recoveries) and `updated_roadmap_json`.
3. Writes a new `rejection_feedback` snapshot.
4. Recalculates every stored application for the seeker.

Returns `{ log, analysis, application, updated_applications: [{ application_id, job_id, status, match_score }] }`.

### `GET /api/ai/rejections` — Seeker

Returns `{ items: [...], total, roadmap }`. Each log includes job info, tags, notes, weight adjustments, updated roadmap, and linked analysis id.

### `GET /api/ai/roadmap` — Seeker

Returns `{ "roadmap": [...] }`. Steps include skill, priority (`CRITICAL`/`HIGH`/`MEDIUM`), state (`to_do`, `recovering`, ...), reason, and related job/certificate context.

---

## 7. Cert Hub+ (seeker-only RBAC)

All `/api/certifications/*` endpoints require `job_seeker`; a provider gets **403**. The public verification endpoint is unauthenticated.

### `GET /api/certifications` — Seeker

Returns `{ items: [...], total }` newest-first. Each certificate includes title, issuer, credential ID, verification hash, verification URL, file URL/name, mapped skills, status (`self_declared`, `pending_review`, `verified`), status factor (`0.25`, `0.50`, `1.00`), and timestamps.

### `POST /api/certifications` — Seeker — `201` — multipart/form-data

| Field | Required | Notes |
| --- | --- | --- |
| `title` | Yes | At least 2 characters |
| `issuer` | Yes | At least 2 characters |
| `mapped_skills` | Yes | Comma-separated or JSON array; normalized through aliases |
| `declaration_type` | No | `upload` (default, becomes `pending_review`) or `self_declared` (factor `0.25`) |
| `credential_id` | Conditional | Required later for verify; also allows review without a file |
| `verification_url` | No | Issuer verification link |
| `file` | Conditional | PDF, PNG, JPG, JPEG, WEBP |

For `upload`, provide a file or at least a credential ID or verification URL. The server computes a SHA-256 hash over the file (or title) plus credential metadata and timestamp.

Side effects (closed-loop): mapped skills sync into the seeker's acquired skills immediately, the profile vector is rebuilt, stored applications are recalculated, and new `certificate_sync` snapshots are written for tracked jobs. Returns:

```json
{
  "certificate": { "...": "..." },
  "sync": { "updated_applications": [], "new_analyses": [] },
  "message": "Certificate is Pending Review. Its mapped skills are synced and scores were recalculated."
}
```

### `POST /api/certifications/{cert_id}/verify` — Seeker owner

Requires a non-empty `credential_id` (otherwise `400`). Sets status `verified`, `verified_at=now`, and the factor becomes `1.00`. Recalculates stored applications, writes `certificate_verified` snapshots for tracked jobs, and unlocks feedback recovery for mapped rejection tags (for example AWS/Cloud). Idempotent when already verified (`already_verified: true`). Returns `{ certificate, sync, already_verified, message }`.

### `DELETE /api/certifications/{cert_id}` — Seeker owner

Deletes the certificate and returns `{ deleted: true, certificate_id }`.

### Showcase log

| Method | Path | Role | Notes |
| --- | --- | --- | --- |
| GET | `/api/certifications/showcase` | Seeker | List showcase entries newest-first |
| POST | `/api/certifications/showcase` | Seeker | **multipart**: `title` (required), `skill_tags`, `status` (`learning` \| `showcase` \| `completed`, default `showcase`), `notes`, `video_url`, or `file` (MP4/WebM/MOV/M4V). Provide a URL or file. Returns `201` |
| DELETE | `/api/certifications/showcase/{showcase_id}` | Seeker owner | Delete an entry |

### `GET /api/verify/{verification_hash}` — Public

Looks up a certificate by its SHA-256 hash. Returns hash validity, title, issuer, holder name, mapped skills, verified status/label, last 4 characters of credential ID, timestamps, and file name. Unknown hash returns `404`.

---

## 8. Directory and search

### `GET /api/directory` — Any auth

Query parameters:

| Parameter | Default | Notes |
| --- | --- | --- |
| `q` | `""` | Search roles, skills, companies, people, domains |
| `domain` | `""` | Exact domain tag |
| `high_match` | `false` | Seekers: keep jobs with live fit >= 75%. Ignored for providers (flagged in `filters`) |
| `verified` | `false` | Verified companies; for providers also filters candidates to those with at least one verified certificate |
| `active_reels` | `false` | Companies/jobs that have reels |

Response:

```json
{
  "jobs": [],
  "companies": [],
  "candidates": [],
  "candidate_privacy": "Candidate profiles are visible only to provider accounts.",
  "filters": { "...": "..." },
  "generated_at": "2026-12-19T10:00:00+00:00"
}
```

- **Seekers** receive jobs (with live `match_score`, sorted by fit) and companies. `candidates` is always an empty array for seekers; candidate profiles are never returned to seeker tokens.
- **Providers** receive companies, jobs, and a candidate list with reported/verified skills and certificate counts. Candidate rows never expose AI gap-engine controls.

---

## 9. Status codes and error shape

Errors use FastAPI's standard shape:

```json
{ "detail": "Human-readable explanation." }
```

| Status | Typical cause |
| --- | --- |
| 400 | Business rule violation (closed job, missing credential ID for verification, unsupported upload type) |
| 401 | Missing/expired/invalid bearer token, wrong email or password |
| 403 | Wrong role for the endpoint, or provider does not own the job/reel/application |
| 404 | Row not found or not visible to the caller |
| 409 | Email already registered |
| 422 | Request validation failed (missing field, bad tag, invalid status) |
