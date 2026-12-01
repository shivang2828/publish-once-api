# Publish Once API — v1 plan

Status: approved. Shivang assigned the complete v1 build to Codex while Claude is offline. The original split below records the plan.

## Scope

A server-side demo for the Zyaku Backend Engineer application. It shows how a client can retry a publish request after reconnecting and how users can look up alerts by region. Use Node.js 22, TypeScript, Express, PostgreSQL, Redis, BullMQ and Docker. All examples and fixtures use fake data.

| Endpoint | Planned behavior |
| --- | --- |
| POST /posts | Accept a post and its original writing time with a client-generated Idempotency-Key. Return a stable 202 response containing the post ID. |
| GET /posts/:id | Return the authenticated author's post and current queued, published or failed status. Return the same 404 for missing and foreign IDs. |
| GET /feed | Return a cursor-paginated feed of the authenticated author's published posts. Read PostgreSQL on a Redis miss or outage. |
| POST /alerts | Save a regional alert with city, state or country labels. Reject coordinates and unrecognized fields. |
| GET /alerts | List regional alerts matching the city, state or country filters. Require at least one region filter. |
| GET /health | Require an API key like the other five endpoints. Report PostgreSQL and Redis availability, with 503 when PostgreSQL is unavailable. |

Alerts are shared among authenticated callers for the requested region. Post data is author-scoped, including the feed. Alert creation applies to this demo's authenticated callers. The demo uses a small allowlist of request fields and keeps sensitive content, headers and query strings out of logs.

## Steps and ownership

| Step | Owner and branch | Files owned | Done when |
| --- | --- | --- | --- |
| 1. Plan | Codex, `codex/plan` | `docs/TASKS.md` plan and Codex entries | Owners, file boundaries, API contract and acceptance checks are recorded. Shivang approves before build work begins. |
| 2. Foundation and schema | Claude, `claude/api` | `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore`, `.env.example`, `AGENTS.md`, `CLAUDE.md`, `migrations/`, `src/config/`, `src/app.ts`, `src/server.ts`, `src/middleware/`, `src/routes/health.ts` | TypeScript builds and migrations initialize PostgreSQL. API-key auth, central errors, private logging and authenticated health are available. Claude defines the app, migration and worker commands used by Compose. |
| 3. Idempotent posts and status | Claude, same branch | `src/routes/posts.ts`, `src/controllers/posts.ts`, `src/services/posts.ts`, `src/models/posts.ts`, and Claude-owned migrations and app wiring | PostgreSQL enforces uniqueness on author plus idempotency key. Concurrent identical requests return the same ID and status code. A different payload using the same key returns 409. Status lookup enforces author ownership. |
| 4. Queue, publishing and feed | Claude, same branch | `src/queue/`, `src/worker.ts`, `src/routes/feed.ts`, `src/controllers/feed.ts`, `src/services/{publishing,feed,feedCache}.ts`, and Claude-owned migrations and app wiring | Queue recovery can find committed work missed during a Redis outage. Repeated jobs cannot publish the same post twice. BullMQ retries with exponential backoff and permanent failure is persisted. The feed uses stable pagination, Redis invalidation and PostgreSQL fallback. |
| 5. Regional alerts | Claude, same branch | `src/routes/alerts.ts`, `src/controllers/alerts.ts`, `src/services/alerts.ts`, `src/models/alerts.ts`, and Claude-owned migrations and app wiring | Authenticated clients can create and find alerts by region. The validator rejects latitude, longitude and other unknown fields. PostgreSQL stores region labels only. |
| 6. Container setup | Codex, `codex/docker` | `Dockerfile`, `.dockerignore`, `docker-compose.yml` | Compose runs API, worker, PostgreSQL and Redis. Migrations run before API and worker start. The API can start while Redis is unavailable. The public local demo key works without extra configuration. |
| 7. Integration tests | Codex, `codex/tests-docs` | `tests/` only | Real PostgreSQL and Redis tests cover simultaneous replay, same-key conflict, a retry after the publish transaction commits, terminal failure, auth and record isolation, region filtering and coordinate rejection, cache invalidation, and feeds with Redis stopped. |
| 8. Reviewer docs and verification | Codex, `codex/tests-docs`; hub `codex/publish-once-notes` | Demo `README.md` and `INTERVIEW_PREP.md`; hub `notes/publish-once-api.md`, `docs/PROJECTS.md` and Codex's task entry | The full stack and tests run together. README includes Compose, curl replay examples and the demo key. Interview prep explains the major files, failure cases, 100× traffic and next steps. The hub records learning notes. |

## Contracts for the build

- Store the post and its dispatch intent in one PostgreSQL transaction. Use the stable post ID as the BullMQ job ID. A dispatcher can recover pending work if enqueueing fails after commit.
- Publish by changing the PostgreSQL row from queued to published in a transaction. Perform the visible publish effect there. A retry after commit must be a no-op for publishing. This guarantee covers this database-backed demo. An external publishing service would need its own idempotency contract.
- Save a key's request fingerprint and immutable acceptance response for retries. Include the client timestamp in the fingerprint after normalization. Use a stable cursor ordered by publication time and ID. Keep cache keys scoped to the author and cursor. Invalidate after successful publication and use a short TTL to bound staleness when invalidation fails.
- Keep demo credentials limited to local synthetic-data use. Do not commit real API keys, coordinates or user data. Keep comments short and explain why each guard exists.
- Claude owns app source, dependencies, configuration and migrations. Codex owns container files, tests and reviewer docs. In the shared task tracker, each agent edits only its own claim and completion lines. Coordinate a contract or dependency change with the owning agent.
- After Shivang approves, push a task claim before implementation. Work on the named branches, use small commits, and pull with rebase from main before each push once main exists. Shivang reviews and merges. Do not force-push or commit directly to main.
- The demo's interview file is requested for this project. Keep the separate learning notes in the hub. Cloud or production deployment, mobile sync and alert delivery are outside v1.

## Claims

- [codex] In progress — steps 6–8 on codex/docker and codex/tests-docs. Dockerfile, .dockerignore, docker-compose.yml, tests/, README.md and INTERVIEW_PREP.md. Container configuration is drafted. PostgreSQL and Redis passed dependency smoke checks. API image and integration tests await the Claude-owned implementation. Hub notes are on codex/publish-once-notes.

- [codex] In progress — complete steps 2–8 on codex/v1 from codex/docker. Files: package.json, package-lock.json, tsconfig.json, .gitignore, .env.example, AGENTS.md, CLAUDE.md, migrations/, src/, Dockerfile, .dockerignore, docker-compose.yml, tests/, README.md and INTERVIEW_PREP.md. Hub learning notes and tracker remain on codex/publish-once-notes.
