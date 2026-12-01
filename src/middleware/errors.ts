import { ErrorRequestHandler } from 'express';

export class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(new Error('Response failed'));
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: { message: error.message } });
  } else if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
    const large = error.type === 'entity.too.large';
    res.status(large ? 413 : 400).json({ error: { message: large ? 'Request is too large' : 'Invalid JSON' } });
  } else {
    // Driver errors can include SQL parameters or article text.
    console.error('Unexpected request failure');
    res.status(500).json({ error: { message: 'Internal server error' } });
  }
};
