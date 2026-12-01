import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { db, transaction } from './config/db';

export async function migrate(): Promise<void> {
  const directory = resolve(__dirname, '../migrations');
  const files = (await readdir(directory)).filter(file => /^\d+_[a-z_]+\.sql$/.test(file)).sort();
  if (!files.length) throw new Error('No migrations found');
  await transaction(async client => {
    // A second migrator must wait before reading the same migration ledger.
    await client.query('SELECT pg_advisory_xact_lock($1)', [71234108]);
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
    for (const name of files) {
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
      if (applied.rowCount) continue;
      await client.query(await readFile(resolve(directory, name), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
  });
}

if (require.main === module) {
  migrate().catch(() => {
    console.error('Database migration failed');
    process.exitCode = 1;
  }).finally(() => db.end());
}
