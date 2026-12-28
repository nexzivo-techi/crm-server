import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const configDirectory = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(configDirectory, '../../.env') });

const optionalText = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().optional()
);
const optionalEmail = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().email().optional()
);
const optionalPassword = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(12).optional()
);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: optionalText,
  TEST_MONGODB_URI: optionalText,
  JWT_SECRET: optionalText,
  JWT_EXPIRES_IN: z.string().trim().min(1).default('30d'),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  API_BASE_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().url().optional()
  ),
  CORS_ORIGINS: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : ''),
    z.string().default('')
  ),
  ADMIN_EMAIL: optionalEmail,
  ADMIN_PASSWORD: optionalPassword,
  TEST_ADMIN_EMAIL: optionalEmail,
  TEST_ADMIN_PASSWORD: optionalPassword,
  SMTP_HOST: optionalText,
  SMTP_PORT: z.preprocess(
    (value) => (value === '' || value == null ? undefined : value),
    z.coerce.number().int().min(1).max(65535).optional()
  ),
  SMTP_USER: optionalText,
  SMTP_PASSWORD: optionalText,
  WHATSAPP_PROVIDER: optionalText,
  WHATSAPP_API_KEY: optionalText,
  STORAGE_PROVIDER: optionalText,
  STORAGE_BUCKET: optionalText,
  REDIS_URL: optionalText,
  PAYMENT_PROVIDER: optionalText,
  PAYMENT_KEY: optionalText,
  PAYMENT_SECRET: optionalText,
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  throw new Error(`Invalid server environment:\n${details}`);
}

export const env = Object.freeze({
  ...parsed.data,
  API_BASE_URL: parsed.data.API_BASE_URL || `http://127.0.0.1:${parsed.data.PORT}/api/v1`,
});

export function validateServerEnv() {
  const missing = ['MONGODB_URI', 'JWT_SECRET'].filter((key) => !env[key]);

  if (missing.length) {
    throw new Error(`Missing required server environment variables: ${missing.join(', ')}`);
  }

  if (env.NODE_ENV === 'production' && env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production.');
  }
  if (env.NODE_ENV === 'production' && /localhost|127\.0\.0\.1/i.test(env.CLIENT_URL)) {
    throw new Error('CLIENT_URL must point to the deployed frontend in production.');
  }
}
