import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { config } from '../config/env';
import { claimDuePosts, markFailed, publishPost } from '../services/publishing';

const queueName = 'publish';
const jobOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 1000 },
  removeOnComplete: { age: 86400, count: 1000 },
  removeOnFail: { age: 86400 },
};

export function startPublisher(publish = publishPost) {
  const producer = new Redis(config.redisUrl, {
    connectTimeout: 1000,
    commandTimeout: 1000,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
  });
  const consumer = new Redis(config.redisUrl, { connectTimeout: 1000, maxRetriesPerRequest: null });
  producer.on('error', () => {});
  consumer.on('error', () => {});
  const queue = new Queue<{ id: string }>(queueName, { connection: producer, prefix: config.prefix });
  const worker = new Worker<{ id: string }>(queueName, async job => {
    try {
      await publish(job.data.id);
    } catch (error) {
      if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) await markFailed(job.data.id);
      throw error;
    }
  }, { connection: consumer, prefix: config.prefix, concurrency: 4 });
  queue.on('error', () => {});
  worker.on('error', () => console.error('Publish worker connection error'));

  let running: Promise<void> | undefined;
  function dispatch() {
    if (producer.status !== 'ready' || running) return;
    running = (async () => {
      for (const id of await claimDuePosts()) {
        const existing = await queue.getJob(id);
        if (existing) {
          // Recover a terminal status if the worker lost PostgreSQL during its final attempt.
          if (await existing.getState() === 'failed') await markFailed(id);
        } else {
          await queue.add('publish', { id }, { ...jobOptions, jobId: id });
        }
      }
    })().catch(() => {}).finally(() => { running = undefined; });
  }

  const timer = setInterval(dispatch, 250);
  dispatch();
  return {
    worker,
    async close() {
      clearInterval(timer);
      try {
        await running;
        await worker.close();
        await queue.close();
      } finally {
        producer.disconnect();
        consumer.disconnect();
      }
    },
  };
}
