import { createApp } from './app';
import { db } from './config/db';
import { config } from './config/env';
import { cacheRedis } from './config/redis';

async function start() {
  await db.query('SELECT 1 FROM schema_migrations LIMIT 1');
  if (config.demoEnabled) console.warn('Public demo key enabled. Use synthetic data only.');
  void cacheRedis.connect().catch(() => {});
  const server = createApp().listen(config.port, () => console.log('Publish Once API listening on port ' + config.port));
  server.on('error', () => {
    console.error('API could not listen');
    cacheRedis.disconnect();
    void db.end();
    process.exitCode = 1;
  });

  function stop() {
    server.close(() => {
      cacheRedis.disconnect();
      void db.end();
    });
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

start().catch(async () => {
  console.error('API startup failed. Check PostgreSQL and run the migrations.');
  await db.end();
  process.exitCode = 1;
});
