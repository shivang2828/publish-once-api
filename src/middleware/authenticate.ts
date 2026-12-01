import { RequestHandler } from 'express';
import { config, digest } from '../config/env';
import { HttpError } from './errors';

export const authenticate: RequestHandler = (req, res, next) => {
  const key = req.get('X-API-Key');
  const author = key && config.authors.get(digest(key));
  if (!author) throw new HttpError(401, 'A valid API key is required');
  res.locals.author = author;
  next();
};
