import express from 'express';
import { authenticate } from './middleware/authenticate';
import { HttpError, errorHandler } from './middleware/errors';
import { alerts } from './routes/alerts';
import { feed } from './routes/feed';
import { health } from './routes/health';
import { posts } from './routes/posts';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    // The private feed cache lives in Redis, not in shared HTTP intermediaries.
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(authenticate);
  app.use(express.json({ limit: '64kb' }));
  app.use('/posts', posts);
  app.use('/feed', feed);
  app.use('/alerts', alerts);
  app.use('/health', health);
  app.use(() => { throw new HttpError(404, 'Route not found'); });
  app.use(errorHandler);
  return app;
}
