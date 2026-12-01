import { db } from '../config/db';
import { useCache } from '../config/redis';
import { config } from '../config/env';
import { HttpError } from '../middleware/errors';
import { isId, timestamp } from '../middleware/input';

interface Cursor { publishedAt: string; id: string }
interface FeedPost {
  id: string;
  title: string;
  body: string;
  writtenAt: Date;
  publishedAt: Date;
}

function readCursor(raw: unknown): Cursor | null {
  if (raw === undefined) return null;
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(raw)) {
    throw new HttpError(400, 'Invalid cursor');
  }
  try {
    const { id, publishedAt } = JSON.parse(Buffer.from(raw, 'base64url').toString());
    if (typeof id !== 'string' || !isId(id)) throw new Error();
    return { id, publishedAt: timestamp(publishedAt) };
  } catch {
    throw new HttpError(400, 'Invalid cursor');
  }
}

export async function listFeed(author: string, limit: number, rawCursor: unknown) {
  const cursor = readCursor(rawCursor);
  const { rows: [feedVersion] } = await db.query<{ version: string }>(
    'SELECT version FROM feed_versions WHERE author_id = $1', [author],
  );
  // PostgreSQL owns the generation, so a publication during a Redis outage still invalidates old pages.
  const key = JSON.stringify([config.prefix, 'feed', author, feedVersion?.version ?? '0', limit, cursor]);
  const cached = await useCache(async client => {
    const raw = await client.get(key);
    return raw === null ? null : JSON.parse(raw);
  });
  if (cached !== null) return { data: cached, cacheHit: true };

  const { rows } = await db.query<FeedPost>(
    'SELECT id, title, body, written_at AS "writtenAt", published_at AS "publishedAt" FROM posts '
    + "WHERE author_id = $1 AND status = 'published' "
    + 'AND ($2::timestamptz IS NULL OR (published_at, id) < ($2::timestamptz, $3::uuid)) '
    + 'ORDER BY published_at DESC, id DESC LIMIT $4',
    [author, cursor?.publishedAt ?? null, cursor?.id ?? null, limit + 1],
  );
  const posts = rows.slice(0, limit);
  const last = posts.at(-1);
  const nextCursor = last && rows.length > limit
    ? Buffer.from(JSON.stringify({ id: last.id, publishedAt: last.publishedAt })).toString('base64url') : null;
  const data = { posts, nextCursor };
  await useCache(client => client.set(key, JSON.stringify(data), 'EX', 30));
  return { data, cacheHit: false };
}
