import { db } from './config/db';
import { startPublisher } from './queue/publish';

async function start() {
  await db.query('SELECT 1 FROM schema_migrations LIMIT 1');
  const publisher = startPublisher();
  console.log('Publish worker started');
  async function stop() {
    const deadline = setTimeout(() => process.exit(1), 10000);
    deadline.unref();
    try {
      await publisher.close();
      await db.end();
    } finally {
      clearTimeout(deadline);
    }
  }
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());
}

start().catch(async () => {
  console.error('Worker startup failed. Check PostgreSQL and run the migrations.');
  await db.end();
  process.exitCode = 1;
});
