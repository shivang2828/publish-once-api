# Publish Once API

A backend demo for the Zyaku Backend Engineer application. It shows how a
creator can retry a post after reconnecting and how readers can find regional
alerts. Synthetic data only.

## Run

```sh
docker compose up --build -d
docker compose logs -f api worker
```

The API listens on localhost:3000. Compose starts PostgreSQL and Redis, runs
migrations, then starts the API and worker. PostgreSQL holds posts, alerts and
pending dispatch work. Redis backs BullMQ and the feed cache. If a port is
already occupied, set PUBLISH_ONCE_API_PORT, PUBLISH_ONCE_POSTGRES_PORT or
PUBLISH_ONCE_REDIS_PORT before starting Compose.

The examples use the public local demo key. To use your own key, set
AUTHOR_API_KEYS to comma-separated author:sha256 pairs. A supplied map replaces
the demo map. Keep raw keys on the client and set ALLOW_DEMO_KEY=false for any
non-demo configuration.

| Method and path | Behavior |
| --- | --- |
| POST /posts | Accept an offline draft and return 202 and its ID. |
| GET /posts/:id | Read your post and its queued, published or failed status. |
| GET /feed | Read your published posts with an optional limit and cursor. |
| POST /alerts | Create an alert with at least one region label. |
| GET /alerts | Find alerts by city, state or country. Supplied filters are combined. |
| GET /health | Check PostgreSQL and Redis with an API key. |

## Try it with synthetic data

Run the same request twice. Both responses return the same ID. Changing the
draft while reusing its key returns 409. Save the returned ID as POST_ID.

```sh
API=http://127.0.0.1:3000
KEY=publish-once-demo-key
for repeat in 1 2; do
  curl -i -X POST "$API/posts" \
    -H "X-API-Key: $KEY" \
    -H 'Content-Type: application/json' \
    -H 'Idempotency-Key: sample-offline-draft-001' \
    -d '{"title":"Sample edition","body":"A synthetic story.","writtenAt":"2030-05-21T01:00:00+05:30"}'
done
```

```sh
curl -sS "$API/posts/$POST_ID" -H "X-API-Key: $KEY"
curl -i "$API/feed?limit=10" -H "X-API-Key: $KEY"
curl -sS "$API/health" -H "X-API-Key: $KEY"
```

Use nextCursor from a feed page as the cursor query parameter. Repeating a
page may return X-Cache: HIT. When Redis is down the response comes from
PostgreSQL and reports MISS. Health reports degraded while Redis is unavailable
and returns 503 if PostgreSQL is unavailable.

```sh
curl -i -X POST "$API/alerts" \
  -H "X-API-Key: $KEY" \
  -H 'Content-Type: application/json' \
  -d '{"title":"Sample flood advisory","message":"Synthetic update.","city":"Sample City","state":"Sample State","country":"Sample Country"}'
curl -sS -G "$API/alerts" -H "X-API-Key: $KEY" \
  --data-urlencode 'city=Sample City' --data-urlencode 'country=Sample Country'
```

## Why a retry publishes once

The API stores the post and dispatch intent together. PostgreSQL enforces one
post per author and idempotency key. BullMQ can run a job more than once, so the
worker updates the post only while it is queued. Once that transaction commits,
later attempts leave its published timestamp unchanged. If Redis disappears,
dispatch remains pending in PostgreSQL. If the worker stays unable to publish,
the post reaches failed after five BullMQ attempts with exponential backoff.

This demo publishes into its PostgreSQL-backed feed. It covers that database
effect. It includes no external publication destinations, mobile client, or
alert delivery.

## Test

```sh
docker compose up -d --wait postgres redis
npm ci
npm test
```

Tests use real PostgreSQL and Redis. Set TEST_DATABASE_URL and TEST_REDIS_URL
for alternate services. The suite creates a temporary PostgreSQL schema, so the test role needs permission
to create schemas. It uses a unique Redis queue prefix. It checks concurrent request replay, a real
worker retry after commit, failed state, access isolation, regional filtering,
feed pagination and invalidation, and queue recovery after a Redis outage.

See INTERVIEW_PREP.md for how to explain the implementation.
