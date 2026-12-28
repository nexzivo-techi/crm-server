import { once } from 'node:events';

const vercelOrigin = process.env.CORS_TEST_ALLOWED_ORIGIN || 'https://crm-client-nexzivo1.vercel.app';
const localhostOrigin = process.env.CORS_TEST_LOCAL_ORIGIN || 'http://localhost:5173';
const rejectedOrigin = 'https://cors-test-untrusted.invalid';
const remoteRoot = (process.env.CORS_TEST_BASE_URL || 'https://crm-server-i0nz.onrender.com').replace(/\/+$/, '');
const remoteApiBase = remoteRoot.endsWith('/api/v1') ? remoteRoot : `${remoteRoot}/api/v1`;
const timeoutMs = 20000;
let failures = 0;
let localServer;

function report(name, error, status) {
  if (error) {
    failures += 1;
    console.log(`FAIL ${name} | status=${status ?? 'unavailable'} | ${error}`);
  } else {
    console.log(`PASS ${name} | status=${status}`);
  }
}

function allowedOrigin(response, origin) {
  return response.headers.get('access-control-allow-origin') === origin
    ? null
    : 'Access-Control-Allow-Origin did not match the allowed origin';
}

async function runTest(targetName, baseUrl, name, path, init, verify) {
  const testName = `${targetName}: ${name}`;
  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const error = verify(response);
    report(testName, error, response.status);
  } catch (error) {
    report(testName, `request failed (${error.name || 'Error'})`);
  }
}

async function testTarget(targetName, baseUrl) {
  await runTest(
    targetName,
    baseUrl,
    'backend connectivity',
    '/health',
    {},
    (response) => response.status === 200 ? null : `expected HTTP 200, received ${response.status}`
  );

  for (const origin of [vercelOrigin, localhostOrigin]) {
    await runTest(
      targetName,
      baseUrl,
      `allowed origin ${origin}`,
      '/health',
      { headers: { Origin: origin } },
      (response) => {
        if (response.status !== 200) {
          return `expected HTTP 200, received ${response.status}`;
        }
        return allowedOrigin(response, origin);
      }
    );
  }

  await runTest(
    targetName,
    baseUrl,
    'OPTIONS preflight permits Content-Type and Authorization',
    '/auth/login',
    {
      method: 'OPTIONS',
      headers: {
        Origin: vercelOrigin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,authorization',
      },
    },
    (response) => {
      if (response.status !== 204) {
        return `expected HTTP 204, received ${response.status}`;
      }
      const originError = allowedOrigin(response, vercelOrigin);
      if (originError) {
        return originError;
      }
      const headers = (response.headers.get('access-control-allow-headers') || '')
        .split(',')
        .map((header) => header.trim().toLowerCase());
      const missing = ['content-type', 'authorization'].filter((header) => !headers.includes(header));
      if (missing.length) {
        return `preflight did not allow ${missing.join(', ')}`;
      }
      return response.headers.get('access-control-allow-credentials') === 'true'
        ? 'credentials must not be enabled for bearer-token CORS'
        : null;
    }
  );

  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    await runTest(
      targetName,
      baseUrl,
      `OPTIONS preflight permits ${method}`,
      '/health',
      {
        method: 'OPTIONS',
        headers: {
          Origin: vercelOrigin,
          'Access-Control-Request-Method': method,
        },
      },
      (response) => {
        if (response.status !== 204) {
          return `expected HTTP 204, received ${response.status}`;
        }
        const methods = (response.headers.get('access-control-allow-methods') || '')
          .split(',')
          .map((allowed) => allowed.trim().toUpperCase());
        return methods.includes(method) ? null : `preflight did not allow ${method}`;
      }
    );
  }

  await runTest(
    targetName,
    baseUrl,
    'POST login returns an HTTP response for dummy credentials',
    '/auth/login',
    {
      method: 'POST',
      headers: {
        Origin: vercelOrigin,
        'Content-Type': 'application/json',
        Authorization: 'Bearer cors-test-dummy-token',
      },
      body: JSON.stringify({
        email: 'cors-test@example.invalid',
        password: 'cors-test-dummy-password',
      }),
    },
    (response) => {
      if (response.status < 200 || response.status > 599) {
        return `expected an HTTP response, received ${response.status}`;
      }
      return allowedOrigin(response, vercelOrigin);
    }
  );

  await runTest(
    targetName,
    baseUrl,
    'CORS headers are present on unsuccessful API responses',
    '/__cors_test_missing_route__',
    { headers: { Origin: vercelOrigin } },
    (response) => {
      if (response.status !== 404) {
        return `expected HTTP 404, received ${response.status}`;
      }
      return allowedOrigin(response, vercelOrigin);
    }
  );

  await runTest(
    targetName,
    baseUrl,
    'unauthorized origin receives no CORS allow-origin header',
    '/health',
    { headers: { Origin: rejectedOrigin } },
    (response) => response.headers.get('access-control-allow-origin')
      ? 'unexpected Access-Control-Allow-Origin header'
      : null
  );
}

try {
  process.env.CLIENT_URL = vercelOrigin;
  process.env.CORS_ORIGINS = [process.env.CORS_ORIGINS, localhostOrigin, vercelOrigin]
    .filter(Boolean)
    .join(',');

  const { default: app } = await import('../src/app.js');
  localServer = app.listen(0, '127.0.0.1');
  await once(localServer, 'listening');
  const localApiBase = `http://127.0.0.1:${localServer.address().port}/api/v1`;

  await testTarget('local backend', localApiBase);
  await testTarget('Render production backend', remoteApiBase);
} finally {
  if (localServer) {
    const closed = once(localServer, 'close');
    localServer.close();
    await closed;
  }
}

if (failures > 0) {
  console.error(`CORS checks failed: ${failures}`);
  process.exitCode = 1;
} else {
  console.log('All CORS checks passed.');
}
