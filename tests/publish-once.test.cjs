const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { Pool } = require('pg');
const Redis = require('ioredis');
const { Queue } = require('bullmq');
const { startRedisProxy } = require('./redis-proxy.cjs');

const admin = new Pool({
  connectionString: process.env.TEST_DATABASE_URL || 'postgres://publish_once:local-demo-only@127.0.0.1:5432/publish_once',
  connectionTimeoutMillis: 3000,
});
const redisUrl = process.env.TEST_REDIS_URL || 'redis://127.0.0.1:6379';
const tag = randomBytes(8).toString('hex');
const schema = 'publish_test_' + tag;
const keys = ['sample-alice-key', 'sample-bob-key'];
const authors = ['sample-alice', 'sample-bob'];
const draft = { title: 'Sample edition', body: 'A synthetic story.', writtenAt: '2030-05-21T01:00:00+05:30' };

let db, server, proxy, cacheRedis, publisher, queue, testRedis, base;
const attempts = new Map();

before(async () => {
  await admin.query('CREATE SCHEMA ' + schema);
  const database = new URL(admin.options.connectionString);
  database.searchParams.set('options', '-c search_path=' + schema);
  proxy = await startRedisProxy(redisUrl);
  process.env.DATABASE_URL = database.toString();
  process.env.REDIS_URL = proxy.url;
  process.env.QUEUE_PREFIX = 'publish-test-' + tag;
  process.env.NODE_ENV = 'test';
  process.env.AUTHOR_API_KEYS = keys.map((key, i) =>
    authors[i] + ':' + createHash('sha256').update(key).digest('hex')
  ).join(',');

  ({ db } = require('../dist/config/db'));
  ({ cacheRedis } = require('../dist/config/redis'));
  await require('../dist/migrate').migrate();
  await require('../dist/migrate').migrate();
  await cacheRedis.connect();

  testRedis = new Redis(redisUrl, { maxRetriesPerRequest: 1, connectTimeout: 1000 });
  queue = new Queue('publish', { connection: testRedis, prefix: process.env.QUEUE_PREFIX });
  const { publishPost } = require('../dist/services/publishing');
  publisher = require('../dist/queue/publish').startPublisher(async id => {
    const { rows: [post] } = await db.query('SELECT title FROM posts WHERE id = $1', [id]);
    const count = (attempts.get(id) || 0) + 1;
    attempts.set(id, count);
    if (post.title === 'Sample permanent failure') throw new Error('Synthetic publishing failure');
    const changed = await publishPost(id);
    // A crash or lost acknowledgement can leave BullMQ retrying a committed publish.
    if (post.title === 'Sample retry after commit' && count === 1 && changed) {
      throw new Error('Synthetic lost acknowledgement');
    }
    return changed;
  });
  await publisher.worker.waitUntilReady();
  server = require('../dist/app').createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
}, { timeout: 20000 });

after(async () => {
  proxy?.reconnect();
  try {
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    await publisher?.close();
    await queue?.obliterate({ force: true });
  } finally {
    await queue?.close();
    testRedis?.disconnect();
    cacheRedis?.disconnect();
    await proxy?.close();
    await db?.end();
    await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await admin.end();
  }
}, { timeout: 20000 });

async function request(path, { key = keys[0], method = 'GET', body, idempotencyKey } = {}) {
  const headers = {};
  if (key) headers['X-API-Key'] = key;
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(base + path, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  return { status: response.status, headers: response.headers, body: await response.json() };
}

function post(idempotencyKey, overrides = {}, key = keys[0]) {
  return request('/posts', { method: 'POST', body: { ...draft, ...overrides }, idempotencyKey, key });
}

async function eventually(check, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(50);
  }
  assert.fail('Condition did not become true within ' + timeout + 'ms');
}

async function state(id, expected, key = keys[0], timeout = 8000) {
  return eventually(async () => {
    const res = await request('/posts/' + id, { key });
    return res.body.status === expected ? res.body : null;
  }, timeout);
}

test('concurrent identical requests produce one row and the same stable receipt', async () => {
  const responses = await Promise.all([post('offline-01'), post('offline-01')]);
  for (const result of responses) assert.equal(result.status, 202);
  const [first, second] = responses;
  assert.deepEqual(second.body, first.body);
  assert.equal(first.headers.get('location'), '/posts/' + first.body.id);
  assert.equal(second.headers.get('location'), first.headers.get('location'));
  assert.equal((await db.query("SELECT 1 FROM posts WHERE author_id = $1 AND idempotency_key = 'offline-01'", [authors[0]])).rowCount, 1);
  const published = await state(first.body.id, 'published');
  assert.equal(published.writtenAt, '2030-05-20T19:30:00.000Z');
  assert.deepEqual((await post('offline-01')).body, first.body);
  assert.equal((await post('offline-01', { title: 'Sample changed draft' })).status, 409);
  assert.equal((await post('offline-01', {}, keys[1])).status, 202);
});

test('a real BullMQ retry after commit publishes only once', async () => {
  const accepted = await post('retry-once', { title: 'Sample retry after commit' });
  assert.equal(accepted.status, 202);
  const id = accepted.body.id;
  const published = await state(id, 'published');
  const completed = await eventually(async () => {
    const job = await queue.getJob(id);
    return job && await job.getState() === 'completed' ? job : null;
  });
  assert.equal(completed.attemptsMade, 2);
  assert.equal(attempts.get(id), 2);
  assert.equal((await state(id, 'published')).publishedAt, published.publishedAt);
  const page = await request('/feed');
  assert.equal(page.body.posts.filter(item => item.id === id).length, 1);
  assert.equal((await db.query('SELECT 1 FROM publish_outbox WHERE post_id = $1', [id])).rowCount, 0);
});

test('terminal worker failure records failed after the configured attempts', { timeout: 30000 }, async () => {
  const { body: { id } } = await post('fail-five', { title: 'Sample permanent failure' });
  await state(id, 'failed', keys[0], 24000);
  const job = await eventually(async () => {
    const failed = await queue.getJob(id);
    return failed && await failed.getState() === 'failed' ? failed : null;
  });
  assert.equal(job.attemptsMade, 5);
  assert.equal(job.opts.backoff.type, 'exponential');
  assert.equal((await request('/feed')).body.posts.some(item => item.id === id), false);
});

test('every route requires auth and foreign and missing posts have the same response', async () => {
  for (const [method, path] of [
    ['POST', '/posts'], ['GET', '/posts/unknown'], ['GET', '/feed'],
    ['POST', '/alerts'], ['GET', '/alerts'], ['GET', '/health'],
  ]) {
    assert.equal((await request(path, { method, key: null })).status, 401);
    assert.equal((await request(path, { method, key: 'bad-key' })).status, 401);
  }
  const { body: { id } } = await post('private-post');
  await state(id, 'published');
  const foreign = await request('/posts/' + id, { key: keys[1] });
  const missing = await request('/posts/20000000-0000-0000-0000-000000000000', { key: keys[1] });
  assert.equal(foreign.status, 404);
  assert.equal(missing.status, 404);
  assert.deepEqual(foreign.body, missing.body);
  assert.ok(!(await request('/feed', { key: keys[1] })).body.posts.some(item => item.id === id));
  assert.equal((await post(undefined)).status, 400);
  assert.equal((await post('bad-date', { writtenAt: '2030-02-31T01:00:00Z' })).status, 400);
  assert.equal((await post('bad-author', { authorId: 'fake' })).status, 400);
  assert.equal((await request('/unknown?token=synthetic')).body.error.message, 'Route not found');
});

test('regional alerts normalize labels, support combined filters and reject coordinates', async () => {
  const alert = { title: 'Sample flood notice', message: 'Synthetic advisory', city: 'Sample City', state: 'Sample State', country: 'Sample Country' };
  const created = await request('/alerts', { method: 'POST', body: alert });
  assert.equal(created.status, 201);
  assert.equal((await request('/alerts?city=SAMPLE%20CITY&country=Sample%20Country', { key: keys[1] })).body.alerts[0].id, created.body.id);
  assert.deepEqual((await request('/alerts?city=Sample%20City&state=Another%20State')).body.alerts, []);
  assert.equal((await request('/alerts', { method: 'POST', body: { ...alert, latitude: 12.3 } })).status, 400);
  assert.equal((await request('/alerts?city=12.3%2C20.5')).status, 400);
  assert.equal((await request('/alerts')).status, 400);
});

test('feed pagination is stable and publishing invalidates cached pages', async () => {
  const url = '/feed?limit=1';
  const initial = await request(url);
  assert.equal(initial.status, 200);
  assert.equal(initial.headers.get('x-cache'), 'MISS');
  assert.equal((await request(url)).headers.get('x-cache'), 'HIT');
  const { body: { id } } = await post('invalidate-feed');
  await state(id, 'published');
  const refreshed = await request(url);
  assert.equal(refreshed.headers.get('x-cache'), 'MISS');
  assert.equal(refreshed.body.posts[0].id, id);
  assert.ok(refreshed.body.nextCursor);
  const next = await request(url + '&cursor=' + refreshed.body.nextCursor);
  assert.equal(next.body.posts[0].id, initial.body.posts[0].id);
  assert.equal((await request('/feed?cursor=bad')).status, 400);
});

test('Redis connection loss preserves feed and writes, then the outbox catches up', async () => {
  let id;
  proxy.disconnect();
  try {
    await eventually(() => cacheRedis.status !== 'ready');
    const health = await request('/health');
    assert.equal(health.status, 200);
    assert.deepEqual(health.body, { status: 'degraded', postgres: 'up', redis: 'down' });
    const { status, headers, body } = await request('/feed');
    assert.equal(status, 200);
    assert.equal(headers.get('x-cache'), 'MISS');
    assert.ok(body.posts.length > 0);
    const accepted = await post('offline-redis');
    assert.equal(accepted.status, 202);
    id = accepted.body.id;
    await state(id, 'queued');
    assert.equal((await db.query('SELECT 1 FROM publish_outbox WHERE post_id = $1', [id])).rowCount, 1);
  } finally {
    proxy.reconnect();
  }
  await state(id, 'published');
  await eventually(async () => (await request('/health')).body.status === 'ok');
  assert.equal((await request('/feed')).body.posts[0].id, id);
});
