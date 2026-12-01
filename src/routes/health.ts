import { Router } from 'express';
import { db } from '../config/db';
import { useCache } from '../config/redis';

export const health = Router();
health.get('/', async (_req, res) => {
  const ping = { text: 'SELECT 1', query_timeout: 1000 };
  const [postgres, redis] = await Promise.all([
    db.query(ping).then(() => 'up', () => 'down'),
    useCache(client => client.ping()).then(status => status === 'PONG' ? 'up' : 'down'),
  ]);
  const status = postgres === 'down' ? 'down' : redis === 'down' ? 'degraded' : 'ok';
  res.status(postgres === 'up' ? 200 : 503).json({ status, postgres, redis });
});
