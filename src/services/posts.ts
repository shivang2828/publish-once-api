import { randomUUID } from 'node:crypto';
import { db, transaction } from '../config/db';
import { digest } from '../config/env';
import { HttpError } from '../middleware/errors';

export interface Draft {
  title: string;
  body: string;
  writtenAt: string;
}

export async function acceptPost(author: string, key: string, draft: Draft) {
  const fingerprint = digest(JSON.stringify([draft.title, draft.body, draft.writtenAt]));
  return transaction(async client => {
    const inserted = await client.query<{ id: string }>(
      'INSERT INTO posts (id, author_id, idempotency_key, request_hash, title, body, written_at) '
      + 'VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (author_id, idempotency_key) DO NOTHING RETURNING id',
      [randomUUID(), author, key, fingerprint, draft.title, draft.body, draft.writtenAt],
    );
    if (inserted.rows[0]) {
      const { id } = inserted.rows[0];
      await client.query('INSERT INTO publish_outbox (post_id) VALUES ($1)', [id]);
      return { id };
    }

    // Under READ COMMITTED this separate statement sees the winner after its commit.
    const { rows: [existing] } = await client.query<{ id: string; request_hash: string }>(
      'SELECT id, request_hash FROM posts WHERE author_id = $1 AND idempotency_key = $2',
      [author, key],
    );
    if (existing.request_hash !== fingerprint) throw new HttpError(409, 'Idempotency key already used for another post');
    return { id: existing.id };
  });
}

export async function getPost(author: string, id: string) {
  const { rows: [post] } = await db.query(
    'SELECT id, title, body, written_at AS "writtenAt", status, published_at AS "publishedAt" '
    + 'FROM posts WHERE author_id = $1 AND id = $2',
    [author, id],
  );
  if (!post) throw new HttpError(404, 'Post not found');
  return post;
}
