import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/recording-worker.js';

function setup(t, overrides = {}) {
  const values = {
    VITE_SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-secret',
    SUPABASE_SECRET_KEY: '',
    DEEPGRAM_API_KEY: 'test-deepgram',
    OPENROUTER_API_KEY: 'test-router',
    ...overrides,
  };
  const before = { ...process.env };
  Object.assign(process.env, values);
  t.after(() => {
    for (const key of Object.keys(values)) {
      if (before[key] === undefined) delete process.env[key];
      else process.env[key] = before[key];
    }
  });
}

async function check() {
  let status;
  const body = await handler({method: 'GET'}, {
    setHeader(name, value) { assert.equal(name, 'Cache-Control'); assert.equal(value, 'no-store'); },
    status(code) { status = code; return this; },
    json(data) { return data; },
  });
  assert.doesNotMatch(JSON.stringify(body), /test-secret|test-deepgram|test-router|private detail/);
  return { status, ...body };
}

test('reports only missing configuration before attempting an upload', async t => {
  setup(t, { SUPABASE_SERVICE_ROLE_KEY: ' ', OPENROUTER_API_KEY: '' });
  const result = await check();
  assert.equal(result.status, 503);
  assert.match(result.error, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(result.error, /OPENROUTER_API_KEY/);
  assert.doesNotMatch(result.error, /DEEPGRAM_API_KEY/);
});

test('accepts a secret-key integration and checks only server permissions with no row data', async t => {
  setup(t, { SUPABASE_SERVICE_ROLE_KEY: '', SUPABASE_SECRET_KEY: 'sb_secret_test-secret' });
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    requests.push({url:new URL(url),opts});
    return Response.json([]);
  });
  assert.deepEqual(await check(), {status:200,ready:true});
  assert.equal(requests.length,1);
  const [{url,opts}] = requests;
  assert.equal(url.pathname, '/rest/v1/recording_jobs');
  assert.equal(url.searchParams.get('select'), 'lease');
  assert.equal(url.searchParams.get('limit'), '0');
  assert.equal(opts.method, 'GET');
  assert.equal(new Headers(opts.headers).get('apikey'), 'sb_secret_test-secret');
});

test('distinguishes public keys, refused credentials and missing migration without leaking provider responses', async t => {
  setup(t, { SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_fake' });
  assert.match((await check()).error, /pública/);
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret';
  let status = 401;
  t.mock.method(globalThis,'fetch',async () =>
    Response.json({code:status === 404 ? 'PGRST205' : '42501',message:'private detail'}, {status}));
  assert.match((await check()).error, /rechazó/);
  status = 404;
  assert.match((await check()).error, /008/);
});
