import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/index.mjs';

const PASSWORD = 'generation-test-password';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const WEBP = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([5, 0, 0, 0]),
  Buffer.from('WEBP', 'ascii'),
  Buffer.from([0]),
]);
const CPHONE = {
  name: 'cphone test',
  kind: 'openai',
  baseUrl: 'https://api.cphone.vip/v1/',
  model: 'gpt-image-2.5',
  apiKey: 'test-cphone-key',
};
const VOLCENGINE = {
  name: 'volcengine test',
  kind: 'custom',
  baseUrl: 'https://ark.cn-beijing.volces.com/api/v3/',
  model: 'doubao-seedream-5-0-260128',
};

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

function unexpectedFetch(url) {
  throw new Error(`Unexpected real network request: ${url}`);
}

async function fixture(t, {
  fetchImpl = unexpectedFetch,
  env = {},
  fileDatabase = false,
  workerEnabled = true,
  recoverTasks = true,
} = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'muse-generation-test-'));
  const dataDir = join(directory, 'data');
  const app = createApp({
    dbPath: fileDatabase ? join(dataDir, 'muse.db') : ':memory:',
    dataDir,
    outboxDir: join(dataDir, 'outbox'),
    publicDir: join(directory, 'public'),
    fetch: fetchImpl,
    env,
    workerEnabled,
    recoverTasks,
  });
  await new Promise((resolveListen, rejectListen) => {
    app.server.once('error', rejectListen);
    app.server.listen(0, '127.0.0.1', resolveListen);
  });
  const handle = { app, dataDir, directory, base: `http://127.0.0.1:${app.server.address().port}` };
  t.after(async () => {
    try {
      await handle.app.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  return handle;
}

function makeClient(base) {
  let cookie = '';
  const api = async (path, { method = 'GET', body, headers = {}, csrf = true } = {}) => {
    const requestHeaders = { ...headers };
    if (['POST', 'PATCH', 'DELETE'].includes(method) && csrf) requestHeaders['X-MUSE-Request'] = '1';
    if (body !== undefined) {
      requestHeaders['Content-Type'] = 'application/json';
    }
    if (cookie) requestHeaders.Cookie = cookie;
    const response = await fetch(`${base}${path}`, {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) {
      const pair = setCookie.split(';', 1)[0];
      cookie = pair === 'muse_session=' || /Max-Age=0/i.test(setCookie) ? '' : pair;
    }
    const text = await response.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    return { status: response.status, body: json, text, response };
  };
  return { api, get cookie() { return cookie; } };
}

async function register(client, email = 'artist@example.com') {
  const result = await client.api('/api/auth/register', {
    method: 'POST', body: { email, password: PASSWORD, name: 'Artist' },
  });
  assert.equal(result.status, 201, result.text);
  return result.body.user;
}

async function createProvider(client, input) {
  const result = await client.api('/api/providers', { method: 'POST', body: input });
  assert.equal(result.status, 201, result.text);
  return result.body.provider;
}

async function createProject(client, prompt = 'A private gallery') {
  const result = await client.api('/api/projects', { method: 'POST', body: { prompt, style: 'collage' } });
  assert.equal(result.status, 201, result.text);
  return result.body.project;
}

async function waitFor(predicate, message = 'condition', timeoutMs = 4_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await delay(10);
  }
  assert.fail(`Timed out waiting for ${message}`);
}

async function waitTask(app, id, status) {
  return waitFor(async () => {
    const task = app.db.prepare('SELECT * FROM generation_tasks WHERE id = ?').get(id);
    if (task?.status === status) return task;
    if (status === 'succeeded' && task?.status === 'failed') {
      assert.fail(`Task failed: ${task.error_code} ${task.error_message}`);
    }
    return null;
  }, `task ${id} to become ${status}`);
}

test('cphone b64 generation is queued once, stores a private PNG and replays idempotently', async (t) => {
  const calls = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    await gate;
    return jsonResponse({ data: [{ b64_json: PNG.toString('base64') }] });
  };
  const { app, base, dataDir } = await fixture(t, {
    fetchImpl,
    env: { TEST_API_KEY: 'environment-key-must-not-win' },
  });
  const client = makeClient(base);
  await register(client);
  const provider = await createProvider(client, CPHONE);
  const metadata = await client.api('/api/providers');
  assert.equal(metadata.body.providers[0].adapter, 'cphone');
  assert.equal(metadata.body.providers[0].keyReady, true);
  assert.equal(metadata.body.providers[0].keySource, 'encrypted');
  assert.equal(metadata.body.providers[0].envKeyName, 'TEST_API_KEY');
  assert.equal(metadata.body.providers[0].hasApiKey, true);
  assert.doesNotMatch(metadata.text, /test-cphone-key|environment-key-must-not-win|api_key_ciphertext/);

  const created = await client.api('/api/creations', {
    method: 'POST',
    body: { prompt: 'A moonlit greenhouse', style: 'paper collage', idempotencyKey: 'cphone-once' },
  });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.body.task.status, 'queued');
  assert.equal(created.body.task.providerId, provider.id);
  await waitFor(() => calls.length === 1, 'cphone request');
  assert.equal(app.db.prepare('SELECT status FROM generation_tasks WHERE id = ?').get(created.body.task.id).status, 'running');

  const replay = await client.api('/api/creations', {
    method: 'POST', body: { prompt: 'No duplicate execution', idempotencyKey: 'cphone-once' },
  });
  assert.equal(replay.status, 200, replay.text);
  assert.equal(replay.body.task.id, created.body.task.id);
  assert.equal(replay.body.project.id, created.body.project.id);
  release();
  const task = await waitTask(app, created.body.task.id, 'succeeded');
  assert.equal(task.error_code, null);
  assert.equal(task.error_message, null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.cphone.vip/v1/images/generations');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-cphone-key');
  assert.match(calls[0].options.headers['User-Agent'], /MUSE/);
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    model: 'gpt-image-2.5',
    prompt: 'A moonlit greenhouse\n\nStyle: paper collage',
    size: '1024x1024',
    quality: 'medium',
    n: 1,
  });
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM projects').get().count, 1);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM generation_tasks').get().count, 1);

  const detail = await client.api(`/api/projects/${created.body.project.id}`);
  assert.equal(detail.body.project.assetCount, 1);
  assert.equal(detail.body.tasks[0].status, 'succeeded');
  assert.equal(detail.body.assets.length, 1);
  const asset = detail.body.assets[0];
  assert.match(asset.url, /^\/api\/assets\/[a-f0-9-]+\/content$/);
  assert.equal(asset.mimeType, 'image/png');
  assert.equal(asset.byteSize, PNG.length);
  assert.equal('storagePath' in asset, false);
  assert.equal('storage_path' in asset, false);
  const stored = app.db.prepare('SELECT * FROM assets WHERE id = ?').get(asset.id);
  assert.equal(stored.url, asset.url);
  assert.match(stored.storage_path, /^assets[\\/]/);
  assert.deepEqual(await readFile(join(dataDir, stored.storage_path)), PNG);

  const content = await fetch(`${base}${asset.url}`, { headers: { Cookie: client.cookie } });
  assert.equal(content.status, 200);
  assert.equal(content.headers.get('content-type'), 'image/png');
  assert.equal(content.headers.get('content-length'), String(PNG.length));
  assert.match(content.headers.get('cache-control'), /^private,/);
  assert.deepEqual(Buffer.from(await content.arrayBuffer()), PNG);
  assertError(await makeClient(base).api(asset.url), 401, 'AUTH_REQUIRED');
  const stranger = makeClient(base);
  await register(stranger, 'stranger@example.com');
  assertError(await stranger.api(asset.url), 404, 'ASSET_NOT_FOUND');
});

test('volcengine URL generation uses environment key, downloads without Authorization and retries', async (t) => {
  const signedUrl = 'https://cdn.example.test/image.webp?signature=do-not-store';
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url === 'https://ark.cn-beijing.volces.com/api/v3/images/generations') {
      return jsonResponse({ data: [{ url: signedUrl }] });
    }
    if (url === signedUrl) {
      return new Response(WEBP, { status: 200, headers: { 'Content-Type': 'image/webp', 'Content-Length': String(WEBP.length) } });
    }
    return unexpectedFetch(url);
  };
  const { app, base } = await fixture(t, {
    fetchImpl,
    env: { VOLCENGINE_API_KEY: 'test-volcengine-key', TEST_API_KEY: 'wrong-gateway-key' },
  });
  const client = makeClient(base);
  await register(client);
  const provider = await createProvider(client, VOLCENGINE);
  const providers = await client.api('/api/providers');
  assert.equal(providers.body.providers[0].adapter, 'volcengine');
  assert.equal(providers.body.providers[0].keyReady, true);
  assert.equal(providers.body.providers[0].keySource, 'environment');
  assert.equal(providers.body.providers[0].envKeyName, 'VOLCENGINE_API_KEY');
  assert.equal(providers.body.providers[0].hasApiKey, false);

  const project = await createProject(client);
  const created = await client.api('/api/tasks', {
    method: 'POST', body: { projectId: project.id, prompt: 'A mountain library', idempotencyKey: 'volc-task' },
  });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.body.task.status, 'queued');
  assert.equal(created.body.task.providerId, provider.id);
  await waitTask(app, created.body.task.id, 'succeeded');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-volcengine-key');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    model: 'doubao-seedream-5-0-260128',
    prompt: 'A mountain library\n\nStyle: collage',
    size: '2K',
    watermark: false,
  });
  assert.equal(calls[1].url, signedUrl);
  assert.equal(calls[1].options.headers.Authorization, undefined);

  const detail = await client.api(`/api/projects/${project.id}`);
  assert.equal(detail.body.assets[0].mimeType, 'image/webp');
  assert.doesNotMatch(detail.text, /do-not-store|cdn\.example\.test/);
  const storedUrl = app.db.prepare('SELECT url FROM assets WHERE task_id = ?').get(created.body.task.id).url;
  assert.match(storedUrl, /^\/api\/assets\//);
  const image = await fetch(`${base}${detail.body.assets[0].url}`, { headers: { Cookie: client.cookie } });
  assert.equal(image.headers.get('content-type'), 'image/webp');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), WEBP);

  const retry = await client.api(`/api/tasks/${created.body.task.id}/retry`, {
    method: 'POST', body: { idempotencyKey: 'volc-retry' },
  });
  assert.equal(retry.status, 201, retry.text);
  assert.equal(retry.body.task.status, 'queued');
  assert.equal(retry.body.task.attempt, 2);
  assert.equal(retry.body.task.providerId, provider.id);
  await waitTask(app, retry.body.task.id, 'succeeded');
  assert.equal(calls.length, 4);
  const finalDetail = await client.api(`/api/projects/${project.id}`);
  assert.equal(finalDetail.body.assets.length, 2);
});

test('supported providers without keys block without fetch and unsupported models keep adapter errors', async (t) => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return unexpectedFetch('must not be called'); };
  const { base } = await fixture(t, { fetchImpl, env: { VOLCENGINE_API_KEY: 'only-volcengine' } });
  const client = makeClient(base);
  await register(client);
  await createProvider(client, { ...CPHONE, apiKey: undefined });
  const providers = await client.api('/api/providers');
  assert.equal(providers.body.providers[0].adapter, 'cphone');
  assert.equal(providers.body.providers[0].keyReady, false);
  assert.equal(providers.body.providers[0].keySource, null);
  assert.equal(providers.body.providers[0].hasApiKey, false);
  const missing = await client.api('/api/creations', {
    method: 'POST', body: { prompt: 'No key means no request', idempotencyKey: 'missing-key' },
  });
  assert.equal(missing.status, 201, missing.text);
  assert.equal(missing.body.task.status, 'blocked');
  assert.equal(missing.body.task.errorCode, 'PROVIDER_KEY_MISSING');
  assert.equal(missing.body.task.errorMessage.includes('TEST_API_KEY'), true);
  assert.equal(calls, 0);

  const providersNow = await client.api('/api/providers');
  const providerId = providersNow.body.activeProviderId;
  const changed = await client.api(`/api/providers/${providerId}`, {
    method: 'PATCH', body: { model: 'gpt-image-not-allowlisted' },
  });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.body.provider.adapter, null);
  const unsupported = await client.api('/api/tasks', {
    method: 'POST', body: { projectId: missing.body.project.id, idempotencyKey: 'unsupported-model' },
  });
  assert.equal(unsupported.status, 201, unsupported.text);
  assert.equal(unsupported.body.task.status, 'blocked');
  assert.equal(unsupported.body.task.errorCode, 'ADAPTER_NOT_IMPLEMENTED');
  assert.equal(calls, 0);
});

test('provider HTTP, invalid response and download failures persist safe errors without assets', async (t) => {
  let mode = 'http';
  const fetchImpl = async (url) => {
    if (mode === 'http') {
      return jsonResponse({ error: 'sensitive-provider-body test-cphone-key' }, 502);
    }
    if (mode === 'invalid') return jsonResponse({ unexpected: true });
    if (url.includes('/images/generations')) return jsonResponse({ data: [{ url: 'https://cdn.example.test/missing.png' }] });
    return jsonResponse({ error: 'download secret must not persist' }, 404);
  };
  const { app, base, dataDir } = await fixture(t, { fetchImpl });
  const client = makeClient(base);
  await register(client);
  await createProvider(client, CPHONE);

  const http = await client.api('/api/creations', {
    method: 'POST', body: { prompt: 'HTTP failure', idempotencyKey: 'http-failure' },
  });
  const httpTask = await waitTask(app, http.body.task.id, 'failed');
  assert.equal(httpTask.error_code, 'PROVIDER_REQUEST_FAILED');
  assert.equal(httpTask.error_message, 'Provider returned HTTP 502.');
  assert.doesNotMatch(httpTask.error_message, /test-cphone-key|sensitive-provider-body/);

  mode = 'invalid';
  const invalid = await client.api('/api/creations', {
    method: 'POST', body: { prompt: 'Invalid response', idempotencyKey: 'invalid-response' },
  });
  const invalidTask = await waitTask(app, invalid.body.task.id, 'failed');
  assert.equal(invalidTask.error_code, 'INVALID_PROVIDER_RESPONSE');
  assert.match(invalidTask.error_message, /no image data/);

  mode = 'download';
  const download = await client.api('/api/creations', {
    method: 'POST', body: { prompt: 'Download failure', idempotencyKey: 'download-failure' },
  });
  const downloadTask = await waitTask(app, download.body.task.id, 'failed');
  assert.equal(downloadTask.error_code, 'IMAGE_DOWNLOAD_FAILED');
  assert.equal(downloadTask.error_message, 'Image download returned HTTP 404.');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM assets').get().count, 0);
  const serialized = await client.api('/api/tasks');
  assert.equal(serialized.body.tasks[0].errorMessage, 'Image download returned HTTP 404.');
  assert.doesNotMatch(serialized.text, /download secret|test-cphone-key/);
  assert.equal(dataDir.includes('test-cphone-key'), false);
});

test('startup recovery resets running tasks and close aborts in-flight work', async (t) => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return jsonResponse({ data: [{ b64_json: PNG.toString('base64') }] });
  };
  const first = await fixture(t, {
    fetchImpl,
    fileDatabase: true,
    workerEnabled: false,
    recoverTasks: false,
  });
  const client = makeClient(first.base);
  await register(client);
  await createProvider(client, CPHONE);
  const created = await client.api('/api/creations', {
    method: 'POST', body: { prompt: 'Recover after restart', idempotencyKey: 'recovery-task' },
  });
  assert.equal(created.body.task.status, 'queued');
  assert.equal(calls.length, 0);
  first.app.db.prepare("UPDATE generation_tasks SET status = 'running' WHERE id = ?").run(created.body.task.id);
  await first.app.close();

  const reopened = createApp({
    dbPath: join(first.dataDir, 'muse.db'),
    dataDir: first.dataDir,
    outboxDir: join(first.dataDir, 'outbox'),
    publicDir: join(first.directory, 'public'),
    fetch: fetchImpl,
    env: {},
    workerEnabled: true,
    recoverTasks: true,
  });
  first.app = reopened;
  await waitTask(reopened, created.body.task.id, 'succeeded');
  assert.equal(calls.length, 1);
  await reopened.close();

  let abortObserved = false;
  let requestStarted;
  const started = new Promise((resolve) => { requestStarted = resolve; });
  const hangingFixture = await fixture(t, {
    fetchImpl: (_url, options) => new Promise((_resolve, reject) => {
      requestStarted();
      options.signal.addEventListener('abort', () => {
        abortObserved = true;
        reject(new DOMException('Aborted by test', 'AbortError'));
      }, { once: true });
    }),
  });
  const hangingClient = makeClient(hangingFixture.base);
  await register(hangingClient, 'abort@example.com');
  await createProvider(hangingClient, CPHONE);
  await hangingClient.api('/api/creations', {
    method: 'POST', body: { prompt: 'Abort during shutdown', idempotencyKey: 'abort-task' },
  });
  await started;
  await hangingFixture.app.close();
  assert.equal(abortObserved, true);
});

test('migration v3 upgrades an existing v2 schema with safe asset columns', async (t) => {
  const first = await fixture(t, { fileDatabase: true, workerEnabled: false, recoverTasks: false });
  const dbPath = join(first.dataDir, 'muse.db');
  await first.app.close();
  const legacy = new DatabaseSync(dbPath);
  legacy.exec(`
    ALTER TABLE generation_tasks DROP COLUMN error_message;
    ALTER TABLE assets DROP COLUMN storage_path;
    ALTER TABLE assets DROP COLUMN mime_type;
    ALTER TABLE assets DROP COLUMN byte_size;
    DELETE FROM schema_migrations WHERE version = 3;
  `);
  legacy.close();

  const reopened = createApp({
    dbPath,
    dataDir: first.dataDir,
    outboxDir: join(first.dataDir, 'outbox'),
    publicDir: join(first.directory, 'public'),
    fetch: unexpectedFetch,
    env: {},
    workerEnabled: false,
    recoverTasks: false,
  });
  first.app = reopened;
  const taskColumns = reopened.db.prepare('PRAGMA table_info(generation_tasks)').all().map((column) => column.name);
  const assetColumns = reopened.db.prepare('PRAGMA table_info(assets)').all().map((column) => column.name);
  assert.ok(taskColumns.includes('provider_id'));
  assert.ok(taskColumns.includes('error_message'));
  for (const column of ['storage_path', 'mime_type', 'byte_size']) assert.ok(assetColumns.includes(column));
  assert.deepEqual(
    reopened.db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((row) => row.version),
    [1, 2, 3],
  );
});

function assertError(result, status, code) {
  assert.equal(result.status, status, result.text);
  assert.equal(result.body?.error?.code, code, result.text);
}
