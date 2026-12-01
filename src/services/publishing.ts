import { db, transaction } from '../config/db';

export async function publishPost(id: string): Promise<boolean> {
  return transaction(async client => {
    // The condition is rechecked after PostgreSQL acquires the row lock.
    const { rows: [post] } = await client.query<{ author_id: string }>(
      "UPDATE posts SET status = 'published', published_at = clock_timestamp() "
      + "WHERE id = $1 AND status = 'queued' RETURNING author_id",
      [id],
    );
    if (!post) return false;

    // A reader sees the new post and its new cache generation together.
    await client.query(
      'INSERT INTO feed_versions (author_id, version) VALUES ($1, 1) '
      + 'ON CONFLICT (author_id) DO UPDATE SET version = feed_versions.version + 1',
      [post.author_id],
    );
    await client.query('DELETE FROM publish_outbox WHERE post_id = $1', [id]);
    return true;
  });
}

export async function markFailed(id: string): Promise<void> {
  await transaction(async client => {
    await client.query("UPDATE posts SET status = 'failed' WHERE id = $1 AND status = 'queued'", [id]);
    await client.query('DELETE FROM publish_outbox WHERE post_id = $1', [id]);
  });
}

export async function claimDuePosts(): Promise<string[]> {
  // A short lease releases the database lock before any Redis call.
  const { rows } = await db.query<{ post_id: string }>(
    "UPDATE publish_outbox SET next_dispatch_at = now() + interval '3 seconds' WHERE post_id IN ("
    + 'SELECT post_id FROM publish_outbox WHERE next_dispatch_at <= now() '
    + 'ORDER BY next_dispatch_at, post_id LIMIT 25 FOR UPDATE SKIP LOCKED) RETURNING post_id',
  );
  return rows.map(row => row.post_id);
}
