# Working on Publish Once API

Follow the shared repository rules in shivang-preparation/AGENTS.md.
Use synthetic data and your own branch. Keep the six endpoints and the
README in sync with the implementation.

## Decisions

- Author identity comes from an API-key digest map. Posts and feed pages are
  author-scoped. Regional alerts are shared with authenticated callers.
- PostgreSQL owns request idempotency, dispatch intent, post state and feed
  generations. Insert the post and dispatch intent in the same transaction.
- Use the post ID as the BullMQ job ID. A short outbox lease lets multiple
  dispatchers share work and recover when one exits.
- The queued-to-published update, feed generation change and outbox deletion
  commit together. Retries after commit leave all three unchanged.
- Redis improves feed latency. PostgreSQL supplies the generation before a
  cache lookup so a publication during an outage makes old pages unreachable.
- PostgreSQL readiness gates startup. Missing Redis delays worker delivery,
  while accepting drafts and reading published posts continue.
- Use generic operational errors. Driver messages may contain request or
  database values.
- The project includes INTERVIEW_PREP.md at Shivang's request. Keep learning
  notes in shivang-preparation as well.

## Verification

Use npm test with PostgreSQL and Redis running. The test suite starts its own
API listener and worker. Use the README's Compose commands for a separate
process-level smoke test.
