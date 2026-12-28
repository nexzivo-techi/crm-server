import cors from 'cors';
import { env } from './env.js';

function normalizeOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }

  try {
    return new URL(value.trim()).origin;
  } catch {
    return null;
  }
}

const allowedOrigins = new Set(
  [
    'https://crm-client-nexzivo1.vercel.app',
    'http://localhost:5173',
    env.CLIENT_URL,
    ...env.CORS_ORIGINS.split(','),
  ]
    .map(normalizeOrigin)
    .filter(Boolean)
);

export const corsMiddleware = cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.has(normalizeOrigin(origin)));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
  credentials: false,
  optionsSuccessStatus: 204,
});
