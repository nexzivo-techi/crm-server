import cors from 'cors';
import { env } from './env.js';

const configuredOrigins = env.CORS_ORIGINS || env.CLIENT_URL;
const allowedOrigins = new Set(
  configuredOrigins.split(',').map((origin) => origin.trim()).filter(Boolean)
);

export const corsMiddleware = cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.has(origin));
  },
});
