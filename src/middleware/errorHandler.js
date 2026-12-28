import { env } from '../config/env.js';

export function notFoundHandler(req, res, next) {
  const error = new Error('Route not found');
  error.statusCode = 404;
  next(error);
}

export function errorHandler(error, req, res, next) {
  const statusCode = error.code === 11000
    ? 409
    : ['ValidationError', 'CastError'].includes(error.name)
      ? 400
      : Number(error.statusCode || error.status) || 500;
  const safeStatusCode = statusCode >= 400 && statusCode <= 599 ? statusCode : 500;
  const message = safeStatusCode >= 500
    ? 'Internal server error'
    : safeStatusCode === 409
      ? 'A record with these values already exists.'
      : error.message || 'Request failed';

  if (safeStatusCode >= 500) {
    if (env.NODE_ENV === 'development') {
      console.error(error.stack || error);
    } else {
      console.error(`[HTTP] ${safeStatusCode} ${error.name || 'Error'}`);
    }
  }

  res.status(safeStatusCode).json({
    success: false,
    message,
    ...(error.name === 'ValidationError'
      ? {
          errors: Object.values(error.errors || {}).map(({ path, message: fieldMessage }) => ({
            field: path,
            message: fieldMessage
          }))
        }
      : {}),
    ...(env.NODE_ENV === 'development' && safeStatusCode >= 500
      ? { errors: [error.stack || String(error)] }
      : {}),
  });
}
