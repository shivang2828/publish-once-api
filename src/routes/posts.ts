import { Router } from 'express';
import { HttpError } from '../middleware/errors';
import { fields, isId, text, timestamp } from '../middleware/input';
import { acceptPost, getPost } from '../services/posts';

export const posts = Router();
posts.post('/', async (req, res) => {
  const key = req.get('Idempotency-Key');
  if (!key || !/^[A-Za-z0-9._~-]{1,128}$/.test(key)) throw new HttpError(400, 'Invalid Idempotency-Key');
  const input = fields(req.body, ['title', 'body', 'writtenAt']);
  const draft = {
    title: text(input.title, 'title', 200),
    body: text(input.body, 'body', 10000),
    writtenAt: timestamp(input.writtenAt),
  };
  const receipt = await acceptPost(res.locals.author, key, draft);
  res.status(202).location('/posts/' + receipt.id).json(receipt);
});
posts.get('/:id', async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(404, 'Post not found');
  res.json(await getPost(res.locals.author, req.params.id));
});
