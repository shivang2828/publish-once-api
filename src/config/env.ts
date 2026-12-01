import 'dotenv/config';
import { createHash } from 'node:crypto';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error('Missing environment setting: ' + name);
  return value;
}

export function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

const demoDigest = digest('publish-once-demo-key');
const allowDemo = process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEMO_KEY === 'true';
const keySetting = process.env.AUTHOR_API_KEYS || (allowDemo ? 'demo:' + demoDigest : '');
const authors = new Map<string, string>();
for (const entry of keySetting.split(',')) {
  const match = /^([A-Za-z0-9_-]{1,64}):([a-fA-F0-9]{64})$/.exec(entry.trim());
  if (!match) throw new Error('AUTHOR_API_KEYS must contain author:sha256 pairs');
  const hash = match[2].toLowerCase();
  if (authors.has(hash) || (hash === demoDigest && !allowDemo)) throw new Error('Invalid API-key configuration');
  authors.set(hash, match[1]);
}

const port = Number(process.env.PORT ?? '3000');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
const prefix = process.env.QUEUE_PREFIX || 'publish-once';
if (!/^[A-Za-z0-9_-]{1,64}$/.test(prefix)) throw new Error('Invalid QUEUE_PREFIX');

export const config = {
  authors,
  demoEnabled: authors.has(demoDigest),
  databaseUrl: required('DATABASE_URL'),
  redisUrl: required('REDIS_URL'),
  prefix,
  port,
};
