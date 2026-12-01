import { Pool, PoolClient } from 'pg';
import { config } from './env';

export const db = new Pool({
  connectionString: config.databaseUrl,
  connectionTimeoutMillis: 1500,
  statement_timeout: 5000,
  query_timeout: 6000,
});
db.on('error', () => console.error('Idle PostgreSQL connection failed'));

export async function transaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  let discardConnection = false;
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => { discardConnection = true; });
    throw error;
  } finally {
    client.release(discardConnection);
  }
}
