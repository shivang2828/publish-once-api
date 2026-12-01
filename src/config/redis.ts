import Redis from 'ioredis';
import { config } from './env';

export const cacheRedis = new Redis(config.redisUrl, {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 0,
  connectTimeout: 1000,
  commandTimeout: 500,
  enableReadyCheck: true,
});
cacheRedis.on('error', () => { /* Cache failures are handled by the caller. */ });

export async function useCache<T>(run: (client: Redis) => Promise<T>): Promise<T | null> {
  if (cacheRedis.status !== 'ready') return null;
  try {
    return await run(cacheRedis);
  } catch {
    return null;
  }
}
