# Nexzivo CRM API

## Requirements

- Node.js 20 or newer
- MongoDB

## Local setup

1. Copy `.env.example` to `.env` and set `MONGODB_URI` and a unique `JWT_SECRET`.
2. Set `CLIENT_URL` and `CORS_ORIGINS` to the frontend origin(s); separate multiple CORS origins with commas.
3. Install dependencies with `npm ci`.
4. Start the API with `npm run dev`, or use `npm start` for a normal process.

The API listens on `PORT` and preserves the existing `/api/v1` routes. `GET /api/v1/health` is a database-independent health check.

## Environment

Required at server startup:

- `MONGODB_URI`: primary MongoDB connection string.
- `JWT_SECRET`: signing and verification secret; production requires at least 32 characters.

Optional:

- `PORT`, `NODE_ENV`, `JWT_EXPIRES_IN`
- `CLIENT_URL`, `CORS_ORIGINS`, `API_BASE_URL`
- `ADMIN_EMAIL`, `ADMIN_PASSWORD` (required only for the admin seed; password must be at least 12 characters)
- `TEST_ADMIN_EMAIL`, `TEST_ADMIN_PASSWORD` (disposable user for database integration tests)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`
- `WHATSAPP_PROVIDER`, `WHATSAPP_API_KEY`
- `STORAGE_PROVIDER`, `STORAGE_BUCKET`
- `REDIS_URL`
- `PAYMENT_PROVIDER`, `PAYMENT_KEY`, `PAYMENT_SECRET`
- `TEST_MONGODB_URI` (a separate disposable database for scripts that mutate data)

Do not commit `.env`. Values in `.env.example` are placeholders. Rotate any credentials that were previously stored in tracked source files.

## Production deployment settings

Set these in Render:

- `CLIENT_URL=https://crm-client-nexzivo1.vercel.app`
- `CORS_ORIGINS=http://localhost:5173` (comma-separate any other allowed frontend origins)

Set this in Vercel for the client project:

- `VITE_API_URL=https://crm-server-i0nz.onrender.com/api/v1`

The API uses bearer tokens in the `Authorization` header, not cookie-based authentication, so CORS credentials are disabled. After changing hosting environment variables, redeploy the relevant service.

## Seeds and maintenance

- `npm run seed:admin`: creates or updates the admin specified by `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
- `npm run seed:uat`: creates sample business records; requires `NODE_ENV=test` and `TEST_MONGODB_URI`.
- `node scripts/maintenance/migrateStudentProjectLinks.js`: dry run; append `--apply` to write the migration.
- `node scripts/maintenance/migrate_nz_ids.js`: one-time migration for databases containing legacy `INN-*` IDs. Review the target database and take a backup before running it; it writes directly to `MONGODB_URI`.

## Tests

- `npm test`: Jest tests that do not require a database.
- `npm run test:cors`: locally starts the Express app and checks CORS behavior; set `CORS_TEST_BASE_URL` to an API base URL such as `https://example.onrender.com/api/v1` to test a deployed backend.
- `npm run test:email`: email-dispatch smoke check (no real SMTP send is implemented by the current service).

Database-mutating scripts under `tests/integration/` and `tests/e2e/` require `NODE_ENV=test` and a distinct `TEST_MONGODB_URI`. They are manual checks and are not run by the production start command. Never point them at production data.

On PowerShell, set those variables in the current terminal before invoking an integration script:

```powershell
$env:NODE_ENV = 'test'
$env:TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/nexzivo_crm_test'
node tests/integration/test_production_readiness.js
```
