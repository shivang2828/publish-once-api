CREATE TABLE posts (
    id uuid PRIMARY KEY,
    author_id text NOT NULL,
    idempotency_key text NOT NULL,
    request_hash text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    written_at timestamptz(3) NOT NULL,
    status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'published', 'failed')),
    published_at timestamptz(3),
    CHECK ((status = 'published') = (published_at IS NOT NULL)),
    UNIQUE (author_id, idempotency_key)
);

CREATE INDEX posts_author_feed ON posts (author_id, published_at DESC, id DESC)
WHERE status = 'published';

-- Keep dispatch intent until a terminal database state exists.
CREATE TABLE publish_outbox (
    post_id uuid PRIMARY KEY REFERENCES posts(id),
    next_dispatch_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX publish_outbox_due ON publish_outbox (next_dispatch_at);
CREATE TABLE feed_versions (author_id text PRIMARY KEY, version bigint NOT NULL);

CREATE TABLE alerts (
    id uuid PRIMARY KEY,
    title text NOT NULL,
    message text NOT NULL,
    city text,
    state text,
    country text,
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    CHECK (city IS NOT NULL OR state IS NOT NULL OR country IS NOT NULL)
);
CREATE INDEX alerts_city ON alerts (city, created_at DESC);
CREATE INDEX alerts_state ON alerts (state, created_at DESC);
CREATE INDEX alerts_country ON alerts (country, created_at DESC);
