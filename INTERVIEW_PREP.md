# Publish Once API interview prep

## Explain it in two minutes

A client writes a draft and an idempotency key while offline. After it reconnects,
it can send the same request repeatedly. PostgreSQL accepts one row for that
author and key. The API returns the saved ID and stores the intent to publish in
the same transaction. A BullMQ worker publishes in the background. A retry after
commit sees a published row and leaves it alone. Readers get an author-scoped
feed, with Redis acceleration and PostgreSQL fallback. Alerts store region
labels and are visible to authenticated callers filtering for those regions.

## Foundation

### package.json, package-lock.json, tsconfig.json

**Why compile TypeScript before running it?** Type checking catches mismatched
function inputs and outputs. The runtime needs JavaScript and production
dependencies. The lockfile lets npm ci install the same dependency versions
from a clean checkout.

### src/config/env.ts, db.ts, redis.ts, and .env.example

**Why have different connections and timeouts?** PostgreSQL owns data and
transactions. Redis cache failures should return quickly so requests can
continue. The BullMQ worker uses a separate connection that can recover after
Redis comes back. The environment template shows local settings and carries
no private API credentials.

### migrations/001_initial.sql and src/migrate.ts

**Why run migrations before the API and worker?** Both rely on tables,
constraints and indexes immediately. The migration runner records each applied
file and holds a PostgreSQL transaction lock so two startup processes cannot
apply the same migration together.

### src/app.ts, server.ts, and middleware/

**Why separate the app factory from the server?** Tests can start the real
Express app on a temporary port. The server owns startup and shutdown.
Authentication runs before JSON parsing. It hashes an API key, finds its author,
and keeps the caller from selecting another author in a request.

**What does the error handler protect?** It gives callers useful validation
and status errors. Unexpected errors use generic responses and logging because
a database driver might include a post body or query parameters.

**Why validate writtenAt?** A timezone makes the same timestamp represent
the same instant everywhere. A calendar check catches dates JavaScript might
roll forward, such as February 31. Normalizing to UTC allows equivalent
timestamps to match the same saved request fingerprint.

## Request idempotency and worker retries

### src/routes/posts.ts and src/services/posts.ts

**Why is a unique constraint stronger than checking first in code?** Two
requests can both look up a key and see nothing before either inserts.
PostgreSQL arbitrates the concurrent insert. The loser reads the saved row
and returns the same ID. A different payload for the same key returns 409.

**Why scope the constraint to the author?** Two different devices may generate
the same key for different people. Uniqueness is meaningful within one account.
Post lookup also filters by author so another author's ID looks like a missing ID.

### src/services/publishing.ts, src/queue/publish.ts, and src/worker.ts

**How does exactly-once publication work?** BullMQ delivers attempts. In one
PostgreSQL transaction the worker changes queued to published, advances the
feed version and clears dispatch intent. The guarded update can change the
post once. The feed only displays published rows.

**What happens when a worker crashes mid-job?** If it crashes before commit,
the transaction rolls back. If it crashes after commit, a redelivered job
finds the row already published. If a crash happens before enqueue, the
outbox lease expires and a dispatcher can try again. Multiple dispatchers
can share work because the lease query skips rows another one has locked.

**What if it keeps failing?** BullMQ makes five attempts with exponential
backoff. The last failure persists failed in PostgreSQL. The dispatcher can
reconcile an existing failed job if the worker could not save the status.
Backoff reduces pressure on a temporarily unhealthy dependency.

## Feed, alerts, and health

### src/routes/feed.ts and src/services/feed.ts

**How are stale pages invalidated?** Each author has a feed version stored
in PostgreSQL. Publishing advances it in the same commit as the post.
Redis keys include that version, the author, and page arguments. A reader
filling an old key cannot replace the current page. Old keys expire after
30 seconds. With Redis unavailable, the feed query goes directly to PostgreSQL.

**Why include ID in the cursor?** Two posts can share a publication timestamp.
The pair of timestamp and ID gives a stable order, so a page boundary skips
neither records nor duplicates them.

### src/routes/alerts.ts and src/services/alerts.ts

**How do alerts avoid exact location?** The API accepts only city, state,
and country fields for location. It validates region labels and rejects
coordinate fields. The database schema stores those region labels. Filters
use normalized, exact label matches.

### src/routes/health.ts

**Why can health return 200 while Redis is unavailable?** The API can still
accept drafts and read existing posts and alerts. A PostgreSQL outage makes
those operations unavailable, so health reports 503.

## Running and verifying it

### Dockerfile, .dockerignore, and docker-compose.yml

**Why share an image across processes?** The API, worker, and migrator use
the same build and dependency versions. Each runs a different command as a
non-root account. Compose waits for the migrator before starting app processes.
The Docker ignore file keeps local settings, tests and dependencies out of
the build context.

### tests/publish-once.test.cjs and tests/redis-proxy.cjs

**How do you prove the retry really ran?** The test commits publication, then
throws to simulate a lost acknowledgement. It checks BullMQ counted a second
attempt and that the database publication time stayed the same. The outage
test cuts Redis connections while the real server remains available to other
projects. It checks PostgreSQL fallback and processes a pending draft after
reconnect.

### README.md and docs/TASKS.md

**How should a reviewer try the demo?** Start Compose, submit the same
synthetic draft twice, and inspect the returned ID and feed. Run the test suite
with real dependencies. The task log records the owner, branch and verification.

## Scaling and next steps

**What would you change at 100× traffic?** Measure database query latency,
queue age, publish failures and cache hit rate first. Increase worker
concurrency and instances within the PostgreSQL connection budget. Use an
indexed queue of due work, examine the feed query plan, and load-test author
hot spots before introducing sharding. Rate-limit incoming writes to protect
the database.

**What would you do next?** Add metrics and tracing with safe identifiers,
operator-controlled failed-job replay, and production credential rotation.
Any external publisher would need an idempotency key or inbox of its own.
A mobile client would need a persistent local queue and a stable key stored
alongside each draft.
