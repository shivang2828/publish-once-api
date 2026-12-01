import { Router } from 'express';
import { HttpError } from '../middleware/errors';
import { fields } from '../middleware/input';
import { listFeed } from '../services/feed';

export const feed = Router();
feed.get('/', async (req, res) => {
  const { limit = '20', cursor } = fields(req.query, ['limit', 'cursor']);
  if (typeof limit !== 'string' || !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit)) {
    throw new HttpError(400, 'limit must be between 1 and 50');
  }
  const page = await listFeed(res.locals.author, Number(limit), cursor);
  res.set('X-Cache', page.cacheHit ? 'HIT' : 'MISS').json(page.data);
});
