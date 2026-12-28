import { once } from 'node:events';

const vercelOrigin = process.env.CORS_TEST_ALLOWED_ORIGIN || 'https://crm-client-nexzivo1.vercel.app';
const localhostOrigin = process.env.CORS_TEST_LOCAL_ORIGIN || 'http://localhost:5173';
const rejectedOrigin = 'https://cors-test-untrusted.invalid';
const remoteBaseUrl = process.env.CORS_TEST_BASE_URL?.trim();
const dummyLoginEmail = remoteBaseUrl ? 'cors-test@example.invalid' : 'not-an-email';
const expectedLoginStatus = remoteBaseUrl ? 401 : 400;
let server;
let apiBaseUrl;

if (remoteBaseUrl) {
  apiBaseUrl = remoteBaseUrl.replace(/\/+$/, '');
} else {
  process.env.CLIENT_URL = vercelOrigin;
  process.env.CORS_ORIGINS = [process.env.CORS_ORIGINS, localhostOrigin, vercelOrigin]
    .filter(Boolean)
    .join(',');

  const { default: app } = await import('../src/app.js');
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  apiBaseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
}

const headersToPrint = [
  'access-control-allow-origin',
  'access-control-allow-methods',
  'access-control-allow-headers',
  'access-control-allow-credentials',
];
let failures = 0;

function responseHeaders(response) {
  return headersToPrint
    .map((name) => `${name}=${response?.headers.get(name) || '<absent>'}`)
    .join('; ');
}

async function runTest(name, path, init, verify) {
  let response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      ...init,
      signal: AbortSignal.timeout(20000),
    });
    const failure = verify(response);
    if (failure) {
      failures += 1;
    }

    console.log(
      `${failure ? 'FAIL' : 'PASS'} ${name} | status=${response.status} | ${responseHeaders(response)}${failure ? ` | ${failure}` : ''}`
    );
  } catch (error) {
    failures += 1;
    console.log(
      `FAIL ${name} | status=unavailable | ${responseHeaders(response)} | request failed (${error.name || 'Error'})`
    );
  }
}

function checkAllowedOrigin(response, expectedOrigin) {
  if (response.headers.get('access-control-allow-origin') !== expectedOrigin) {
    return `expected Access-Control-Allow-Origin to match ${expectedOrigin}`;
  }
  return null;
}

await runTest(
  'Allowed Vercel origin',
  '/health',
  { headers: { Origin: vercelOrigin } },
  (response) => response.status !== 200
    ? `expected HTTP 200, received ${response.status}`
    : checkAllowedOrigin(response, vercelOrigin)
);

await runTest(
  'Allowed localhost origin',
  '/health',
  { headers: { Origin: localhostOrigin } },
  (response) => response.status !== 200
    ? `expected HTTP 200, received ${response.status}`
    : checkAllowedOrigin(response, localhostOrigin)
);

await runTest(
  'OPTIONS preflight and requested headers',
  '/auth/login',
  {
    method: 'OPTIONS',
    headers: {
      Origin: vercelOrigin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type,accept',
    },
  },
  (response) => {
    if (response.status !== 204) {
      return `expected HTTP 204, received ${response.status}`;
    }

    const originFailure = checkAllowedOrigin(response, vercelOrigin);
    if (originFailure) {
      return originFailure;
    }

    const methods = (response.headers.get('access-control-allow-methods') || '')
      .split(',')
      .map((method) => method.trim().toUpperCase());
    const requiredMethods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
    const missingMethod = requiredMethods.find((method) => !methods.includes(method));
    if (missingMethod) {
      return `Access-Control-Allow-Methods is missing ${missingMethod}`;
    }

    const allowedHeaders = (response.headers.get('access-control-allow-headers') || '')
      .split(',')
      .map((header) => header.trim().toLowerCase());
    const requiredHeaders = ['content-type', 'authorization', 'accept'];
    const missingHeader = requiredHeaders.find((header) => !allowedHeaders.includes(header));
    if (missingHeader) {
      return `Access-Control-Allow-Headers is missing ${missingHeader}`;
    }

    if (response.headers.get('access-control-allow-credentials') === 'true') {
      return 'cookie credentials should not be enabled for bearer-token authentication';
    }

    return null;
  }
);

await runTest(
  'POST login with dummy credentials',
  '/auth/login',
  {
    method: 'POST',
    headers: {
      Origin: vercelOrigin,
      'Content-Type': 'application/json',
      Authorization: 'Bearer cors-test-token',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      email: dummyLoginEmail,
      password: 'cors-test-invalid-password',
    }),
  },
  (response) => {
    const originFailure = checkAllowedOrigin(response, vercelOrigin);
    if (originFailure) {
      return originFailure;
    }
    if (response.status !== expectedLoginStatus) {
      return `expected HTTP ${expectedLoginStatus} for dummy credentials, received ${response.status}`;
    }
    return null;
  }
);

await runTest(
  'Reject unauthorized origin',
  '/health',
  { headers: { Origin: rejectedOrigin } },
  (response) => response.headers.get('access-control-allow-origin')
    ? `unexpected Access-Control-Allow-Origin: ${response.headers.get('access-control-allow-origin')}`
    : null
);

await runTest(
  'CORS headers on API error response',
  '/__cors_test_missing_route__',
  { headers: { Origin: vercelOrigin } },
  (response) => response.status !== 404
    ? `expected HTTP 404, received ${response.status}`
    : checkAllowedOrigin(response, vercelOrigin)
);

if (server) {
  const closed = once(server, 'close');
  server.close();
  await closed;
}

if (failures > 0) {
  console.error(`CORS checks failed: ${failures}`);
  process.exitCode = 1;
} else {
  console.log('All CORS checks passed.');
}
