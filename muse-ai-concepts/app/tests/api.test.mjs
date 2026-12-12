import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../server/index.mjs';
import { addCreditEntry } from '../server/database.mjs';

const PASSWORD = 'correct-horse-battery-staple';
const NEW_PASSWORD = 'a-new-and-longer-password';

async function fixture(t, { withPublic = false, fileDatabase = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'muse-api-test-'));
  const dataDir = join(directory, 'data');
  const outboxDir = join(dataDir, 'outbox');
  const publicDir = join(directory, 'public');
  if (withPublic) {
    await mkdir(publicDir, { recursive: true });
    await writeFile(join(publicDir, 'index.html'), '<!doctype html><title>MUSE test</title><script src="/app.js"></script>');
    await writeFile(join(publicDir, 'app.js'), 'window.MUSE_TEST = true;\n');
    await writeFile(join(directory, 'outside-secret.txt'), 'must not be served');
  }
  const app = createApp({
    dbPath: fileDatabase ? join(dataDir, 'muse.db') : ':memory:',
    dataDir,
    outboxDir,
    publicDir,
  });
  await new Promise((resolveListen, rejectListen) => {
    app.server.once('error', rejectListen);
    app.server.listen(0, '127.0.0.1', resolveListen);
  });
  const address = app.server.address();
  const base = `http://127.0.0.1:${address.port}`;
  const handle = { app, base, directory, dataDir, outboxDir, publicDir };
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
  let lastSetCookie = null;
  const api = async (path, options = {}) => {
    const {
      method = 'GET',
      body,
      rawBody,
      headers = {},
      csrf = true,
    } = options;
    const requestHeaders = { ...headers };
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && csrf && !Object.keys(requestHeaders).some((key) => key.toLowerCase() === 'x-muse-request')) {
      requestHeaders['X-MUSE-Request'] = '1';
    }
    let payload;
    if (rawBody !== undefined) {
      payload = rawBody;
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      if (!Object.keys(requestHeaders).some((key) => key.toLowerCase() === 'content-type')) {
        requestHeaders['Content-Type'] = 'application/json';
      }
    }
    if (cookie) requestHeaders.Cookie = cookie;
    const response = await fetch(`${base}${path}`, { method, headers: requestHeaders, body: payload });
    lastSetCookie = response.headers.get('set-cookie');
    if (lastSetCookie) {
      const pair = lastSetCookie.split(';', 1)[0];
      if (/Max-Age=0/i.test(lastSetCookie) || pair === 'muse_session=') cookie = '';
      else if (pair.startsWith('muse_session=')) cookie = pair;
    }
    const text = await response.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        // Static responses are intentionally not JSON.
      }
    }
    return { response, status: response.status, body: json, text, setCookie: lastSetCookie };
  };
  return {
    api,
    get cookie() { return cookie; },
    get token() { return cookie.startsWith('muse_session=') ? cookie.slice('muse_session='.length) : ''; },
    get lastSetCookie() { return lastSetCookie; },
  };
}

function assertError(result, status, code) {
  assert.equal(result.status, status, result.text);
  assert.equal(result.body?.error?.code, code, result.text);
  assert.equal(typeof result.body?.error?.message, 'string');
  assert.equal(Object.keys(result.body?.error || {}).length, 2);
}

async function register(client, email = 'alice@example.com', extra = {}) {
  const result = await client.api('/api/auth/register', {
    method: 'POST',
    body: { email, password: PASSWORD, name: 'Alice', ...extra },
  });
  assert.equal(result.status, 201, result.text);
  return result.body.user;
}

async function createProject(client, values = {}) {
  const result = await client.api('/api/projects', {
    method: 'POST',
    body: { prompt: 'A luminous paper garden', style: 'paper-cut', ...values },
  });
  assert.equal(result.status, 201, result.text);
  return result.body.project;
}

const providerInput = {
  name: 'Primary provider',
  kind: 'openai',
  baseUrl: 'https://api.example.com/v1',
  model: 'image-model-v1',
  apiKey: 'sk-super-secret-key',
};

test('health, static files, security headers and API 404', async (t) => {
  const { base } = await fixture(t, { withPublic: true });
  const client = makeClient(base);
  const health = await client.api('/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(health.body, { ok: true });
  assert.match(health.response.headers.get('content-security-policy'), /img-src 'self' data: https:/);
  assert.match(health.response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(health.response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(health.response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(health.response.headers.get('cache-control'), 'no-store');

  const index = await client.api('/');
  assert.equal(index.status, 200);
  assert.match(index.response.headers.get('content-type'), /^text\/html/);
  assert.match(index.text, /MUSE test/);
  const script = await client.api('/app.js');
  assert.equal(script.status, 200);
  assert.match(script.text, /MUSE_TEST/);
  const head = await client.api('/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.text, '');

  const traversal = await client.api('/..%2Foutside-secret.txt');
  assert.equal(traversal.status, 403);
  assert.doesNotMatch(traversal.text, /must not be served/);
  const missing = await client.api('/outside-secret.txt');
  assert.equal(missing.status, 404);
  assert.doesNotMatch(missing.text, /must not be served/);
  const apiMissing = await client.api('/api/not-a-route');
  assertError(apiMissing, 404, 'API_NOT_FOUND');
  const wrongMethod = await client.api('/api/health', { method: 'POST' });
  assertError(wrongMethod, 405, 'METHOD_NOT_ALLOWED');
});

test('registration validation, duplicate email, cookie sessions, login and logout', async (t) => {
  const { app, base } = await fixture(t);
  const client = makeClient(base);
  assertError(await client.api('/api/auth/register', {
    method: 'POST', body: { email: 'not-an-email', password: PASSWORD },
  }), 400, 'VALIDATION_ERROR');
  assertError(await client.api('/api/auth/register', {
    method: 'POST', body: { email: 'alice@example.com', password: 'short' },
  }), 400, 'VALIDATION_ERROR');
  assertError(await client.api('/api/auth/register', {
    method: 'POST', body: { email: 'alice@example.com', password: 'x'.repeat(201) },
  }), 400, 'VALIDATION_ERROR');

  const user = await register(client, 'Alice@Example.COM');
  assert.equal(user.email, 'alice@example.com');
  assert.equal(user.name, 'Alice');
  assert.deepEqual(user.preferences, { defaultStyle: '', notify: true, reducedMotion: false });
  assert.equal('password' in user, false);
  assert.equal('password_hash' in user, false);
  assert.match(client.lastSetCookie, /HttpOnly/i);
  assert.match(client.lastSetCookie, /SameSite=Lax/i);
  assert.match(client.lastSetCookie, /Path=\//i);
  assert.doesNotMatch(client.lastSetCookie, /Max-Age=/i);
  const session = app.db.prepare('SELECT * FROM sessions WHERE user_id = ?').get(user.id);
  assert.notEqual(session.token_hash, client.token);
  assert.match(session.token_hash, /^[a-f0-9]{64}$/);
  const sessionLifetime = new Date(session.expires_at) - new Date(session.created_at);
  assert.equal(sessionLifetime, 24 * 60 * 60 * 1000);
  const passwordHash = app.db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id).password_hash;
  assert.match(passwordHash, /^scrypt\$16384\$8\$1\$/);
  assert.doesNotMatch(passwordHash, new RegExp(PASSWORD));

  const me = await client.api('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.id, user.id);
  assertError(await client.api('/api/auth/register', {
    method: 'POST', body: { email: 'ALICE@example.com', password: PASSWORD },
  }), 409, 'EMAIL_EXISTS');

  const logout = await client.api('/api/auth/logout', { method: 'POST' });
  assert.deepEqual(logout.body, { ok: true });
  assert.match(logout.setCookie, /Max-Age=0/i);
  assert.equal(client.cookie, '');
  assertError(await client.api('/api/auth/me'), 401, 'AUTH_REQUIRED');

  const wrongPassword = await client.api('/api/auth/login', {
    method: 'POST', body: { email: user.email, password: 'definitely-wrong-password' },
  });
  const unknownUser = await client.api('/api/auth/login', {
    method: 'POST', body: { email: 'nobody@example.com', password: PASSWORD },
  });
  assertError(wrongPassword, 401, 'INVALID_CREDENTIALS');
  assertError(unknownUser, 401, 'INVALID_CREDENTIALS');
  assert.equal(wrongPassword.body.error.message, unknownUser.body.error.message);

  const login = await client.api('/api/auth/login', {
    method: 'POST', body: { email: user.email.toUpperCase(), password: PASSWORD, remember: true },
  });
  assert.equal(login.status, 200, login.text);
  assert.equal(login.body.user.id, user.id);
  assert.match(login.setCookie, /Max-Age=2592000/i);
  const remembered = app.db.prepare('SELECT * FROM sessions WHERE user_id = ?').get(user.id);
  assert.equal(new Date(remembered.expires_at) - new Date(remembered.created_at), 30 * 24 * 60 * 60 * 1000);
  assert.equal((await client.api('/api/auth/me')).body.user.id, user.id);
});

test('projects have no seed data and support CRUD, search and favorite filters', async (t) => {
  const { base } = await fixture(t);
  const client = makeClient(base);
  await register(client);
  assert.deepEqual((await client.api('/api/projects')).body, { projects: [] });
  assertError(await client.api('/api/projects', { method: 'POST', body: { prompt: '   ' } }), 400, 'VALIDATION_ERROR');

  const longPrompt = `${'🎨'.repeat(30)} beyond the title`;
  const first = await createProject(client, { prompt: longPrompt, style: 'collage' });
  assert.equal(first.title, '🎨'.repeat(28));
  assert.equal(first.taskCount, 0);
  assert.equal(first.assetCount, 0);
  assert.equal(first.favorite, false);
  await delay(5);
  const second = await createProject(client, {
    title: 'Watercolor Dreams', prompt: 'A quiet lake at dawn', style: 'watercolor',
  });
  const listed = await client.api('/api/projects');
  assert.equal(listed.body.projects.length, 2);
  assert.equal(listed.body.projects[0].id, second.id);

  const searched = await client.api('/api/projects?query=quiet%20lake');
  assert.deepEqual(searched.body.projects.map((project) => project.id), [second.id]);
  const styleSearch = await client.api('/api/projects?query=COLLAGE');
  assert.deepEqual(styleSearch.body.projects.map((project) => project.id), [first.id]);
  const updated = await client.api(`/api/projects/${first.id}`, {
    method: 'PATCH', body: { title: 'Favorite garden', favorite: true },
  });
  assert.equal(updated.status, 200, updated.text);
  assert.equal(updated.body.project.favorite, true);
  assert.equal(updated.body.project.title, 'Favorite garden');
  const favorites = await client.api('/api/projects?favorite=true');
  assert.deepEqual(favorites.body.projects.map((project) => project.id), [first.id]);
  assert.deepEqual((await client.api('/api/projects?favorite=0')).body.projects.map((project) => project.id), [second.id]);
  assertError(await client.api(`/api/projects/${first.id}`, {
    method: 'PATCH', body: { favorite: 'yes' },
  }), 400, 'VALIDATION_ERROR');
  assertError(await client.api(`/api/projects/${first.id}`, {
    method: 'PATCH', body: { prompt: 'not editable here' },
  }), 400, 'VALIDATION_ERROR');

  const detail = await client.api(`/api/projects/${first.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.project.id, first.id);
  assert.deepEqual(detail.body.tasks, []);
  assert.deepEqual(detail.body.assets, []);
  assert.equal((await client.api(`/api/projects/${second.id}`, { method: 'DELETE' })).status, 200);
  assertError(await client.api(`/api/projects/${second.id}`), 404, 'PROJECT_NOT_FOUND');
  assert.equal((await client.api('/api/projects')).body.projects.length, 1);
});

test('users cannot access or mutate another user\'s projects or tasks', async (t) => {
  const { base } = await fixture(t);
  const alice = makeClient(base);
  const bob = makeClient(base);
  await register(alice, 'alice@example.com');
  await register(bob, 'bob@example.com', { name: 'Bob' });
  const project = await createProject(alice);
  const task = await alice.api('/api/tasks', { method: 'POST', body: { projectId: project.id } });
  assert.equal(task.status, 201, task.text);

  assertError(await bob.api(`/api/projects/${project.id}`), 404, 'PROJECT_NOT_FOUND');
  assertError(await bob.api(`/api/projects/${project.id}`, {
    method: 'PATCH', body: { favorite: true },
  }), 404, 'PROJECT_NOT_FOUND');
  assertError(await bob.api(`/api/projects/${project.id}`, { method: 'DELETE' }), 404, 'PROJECT_NOT_FOUND');
  assertError(await bob.api('/api/tasks', {
    method: 'POST', body: { projectId: project.id },
  }), 404, 'PROJECT_NOT_FOUND');
  assertError(await bob.api(`/api/tasks/${task.body.task.id}/retry`, { method: 'POST' }), 404, 'TASK_NOT_FOUND');
  assert.deepEqual((await bob.api('/api/projects')).body.projects, []);
  assert.deepEqual((await bob.api('/api/tasks')).body.tasks, []);
  assert.equal((await alice.api(`/api/projects/${project.id}`)).status, 200);
});

test('tasks are honestly blocked, idempotent and retry attempts are recorded', async (t) => {
  const { app, base } = await fixture(t);
  const client = makeClient(base);
  await register(client);
  const project = await createProject(client, { prompt: 'Use the project prompt', style: 'ink' });
  const first = await client.api('/api/tasks', {
    method: 'POST',
    headers: { 'Idempotency-Key': 'task-key-one' },
    body: { projectId: project.id },
  });
  assert.equal(first.status, 201, first.text);
  assert.equal(first.body.task.status, 'blocked');
  assert.equal(first.body.task.errorCode, 'PROVIDER_NOT_CONFIGURED');
  assert.equal(first.body.task.providerId, null);
  assert.equal(first.body.task.prompt, 'Use the project prompt');
  assert.equal(first.body.task.style, 'ink');
  assert.equal(first.body.task.attempt, 1);
  const replay = await client.api('/api/tasks', {
    method: 'POST',
    headers: { 'Idempotency-Key': 'task-key-one' },
    body: { projectId: project.id, prompt: 'A different payload cannot duplicate the task' },
  });
  assert.equal(replay.status, 200, replay.text);
  assert.equal(replay.body.task.id, first.body.task.id);
  assert.equal((await client.api('/api/tasks')).body.tasks.length, 1);

  const second = await client.api('/api/tasks', {
    method: 'POST',
    body: { projectId: project.id, prompt: 'Another task', idempotencyKey: 'task-key-two' },
  });
  assert.equal(second.status, 201, second.text);
  const secondReplay = await client.api('/api/tasks', {
    method: 'POST', body: { projectId: project.id, idempotencyKey: 'task-key-two' },
  });
  assert.equal(secondReplay.body.task.id, second.body.task.id);
  assert.equal((await client.api('/api/tasks')).body.tasks.length, 2);

  const retry = await client.api(`/api/tasks/${first.body.task.id}/retry`, { method: 'POST' });
  assert.equal(retry.status, 201, retry.text);
  assert.notEqual(retry.body.task.id, first.body.task.id);
  assert.equal(retry.body.task.projectId, project.id);
  assert.equal(retry.body.task.attempt, 2);
  assert.equal(retry.body.task.retryOf, first.body.task.id);
  const retryWithKey = await client.api(`/api/tasks/${first.body.task.id}/retry`, {
    method: 'POST', headers: { 'Idempotency-Key': 'retry-key-one' },
  });
  assert.equal(retryWithKey.body.task.attempt, 3);
  const retryReplay = await client.api(`/api/tasks/${first.body.task.id}/retry`, {
    method: 'POST', headers: { 'Idempotency-Key': 'retry-key-one' },
  });
  assert.equal(retryReplay.status, 200);
  assert.equal(retryReplay.body.task.id, retryWithKey.body.task.id);
  assert.equal((await client.api('/api/tasks')).body.tasks.length, 4);
  assert.equal((await client.api('/api/tasks?limit=2')).body.tasks.length, 2);
  assertError(await client.api('/api/tasks?limit=0'), 400, 'VALIDATION_ERROR');

  const provider = await client.api('/api/providers', { method: 'POST', body: providerInput });
  assert.equal(provider.status, 201, provider.text);
  const withProvider = await client.api('/api/tasks', { method: 'POST', body: { projectId: project.id } });
  assert.equal(withProvider.status, 201, withProvider.text);
  assert.equal(withProvider.body.task.status, 'blocked');
  assert.equal(withProvider.body.task.errorCode, 'ADAPTER_NOT_IMPLEMENTED');
  assert.equal(withProvider.body.task.providerId, provider.body.provider.id);
  assert.equal(
    app.db.prepare('SELECT provider_id FROM generation_tasks WHERE id = ?').get(withProvider.body.task.id).provider_id,
    provider.body.provider.id,
  );
  const detail = await client.api(`/api/projects/${project.id}`);
  assert.equal(detail.body.project.taskCount, 5);
  assert.equal(detail.body.tasks.length, 5);
});

test('creations atomically create a project and first task with idempotent replay', async (t) => {
  const { app, base } = await fixture(t);
  const client = makeClient(base);
  const input = {
    title: 'Atomic creation',
    prompt: 'A single request creates both records',
    style: 'paper-cut',
    idempotencyKey: 'creation-key-one',
  };
  assertError(await makeClient(base).api('/api/creations', { method: 'POST', body: input }), 401, 'AUTH_REQUIRED');
  const user = await register(client);
  assertError(await client.api('/api/creations', {
    method: 'POST', body: input, csrf: false,
  }), 403, 'CSRF_REJECTED');
  assertError(await client.api('/api/creations', {
    method: 'POST', body: { prompt: ' ', idempotencyKey: 'invalid-creation' },
  }), 400, 'VALIDATION_ERROR');

  const first = await client.api('/api/creations', { method: 'POST', body: input });
  assert.equal(first.status, 201, first.text);
  assert.equal(first.body.project.title, 'Atomic creation');
  assert.equal(first.body.project.taskCount, 1);
  assert.equal(first.body.project.assetCount, 0);
  assert.equal(first.body.task.projectId, first.body.project.id);
  assert.equal(first.body.task.status, 'blocked');
  assert.equal(first.body.task.errorCode, 'PROVIDER_NOT_CONFIGURED');
  assert.equal(first.body.task.providerId, null);

  const replay = await client.api('/api/creations', {
    method: 'POST',
    body: { prompt: 'A replay cannot create another project', idempotencyKey: input.idempotencyKey },
  });
  assert.equal(replay.status, 200, replay.text);
  assert.equal(replay.body.project.id, first.body.project.id);
  assert.equal(replay.body.task.id, first.body.task.id);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM projects WHERE user_id = ?').get(user.id).count, 1);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM generation_tasks WHERE user_id = ?').get(user.id).count, 1);

  app.db.exec(`
    CREATE TRIGGER test_fail_creation_task
    BEFORE INSERT ON generation_tasks
    WHEN NEW.idempotency_key = 'creation-key-failure'
    BEGIN SELECT RAISE(ABORT, 'forced creation task failure'); END;
  `);
  const failed = await client.api('/api/creations', {
    method: 'POST',
    body: { prompt: 'This project must roll back', idempotencyKey: 'creation-key-failure' },
  });
  app.db.exec('DROP TRIGGER test_fail_creation_task');
  assertError(failed, 500, 'INTERNAL_ERROR');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM projects WHERE user_id = ?').get(user.id).count, 1);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM generation_tasks WHERE user_id = ?').get(user.id).count, 1);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM projects WHERE prompt = ?').get('This project must roll back').count, 0);

  const provider = await client.api('/api/providers', { method: 'POST', body: providerInput });
  assert.equal(provider.status, 201, provider.text);
  const withProvider = await client.api('/api/creations', {
    method: 'POST',
    body: { prompt: 'Record the active provider', idempotencyKey: 'creation-key-two' },
  });
  assert.equal(withProvider.status, 201, withProvider.text);
  assert.equal(withProvider.body.task.status, 'blocked');
  assert.equal(withProvider.body.task.errorCode, 'ADAPTER_NOT_IMPLEMENTED');
  assert.equal(withProvider.body.task.providerId, provider.body.provider.id);
  assert.equal(withProvider.body.project.taskCount, 1);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM projects WHERE user_id = ?').get(user.id).count, 2);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM generation_tasks WHERE user_id = ?').get(user.id).count, 2);
});

test('provider CRUD, activation and deletion never expose plaintext or ciphertext keys', async (t) => {
  const { app, base } = await fixture(t);
  const alice = makeClient(base);
  const bob = makeClient(base);
  const aliceUser = await register(alice, 'alice@example.com');
  await register(bob, 'bob@example.com', { name: 'Bob' });
  assert.deepEqual((await alice.api('/api/providers')).body, { providers: [], activeProviderId: null });
  assertError(await alice.api('/api/providers', {
    method: 'POST', body: { ...providerInput, baseUrl: 'http://api.example.com' },
  }), 400, 'VALIDATION_ERROR');
  assertError(await alice.api('/api/providers', {
    method: 'POST', body: { ...providerInput, kind: 'unsupported' },
  }), 400, 'VALIDATION_ERROR');

  const firstResult = await alice.api('/api/providers', { method: 'POST', body: providerInput });
  assert.equal(firstResult.status, 201, firstResult.text);
  const first = firstResult.body.provider;
  assert.equal(first.isActive, true);
  assert.equal(first.hasApiKey, true);
  assert.equal('apiKey' in first, false);
  assert.equal('api_key_ciphertext' in first, false);
  assert.doesNotMatch(firstResult.text, /sk-super-secret-key|ciphertext/);
  const firstSecret = app.db.prepare('SELECT api_key_ciphertext FROM providers WHERE id = ?').get(first.id).api_key_ciphertext;
  assert.match(firstSecret, /^v1\./);
  assert.doesNotMatch(firstSecret, /sk-super-secret-key/);

  const secondResult = await alice.api('/api/providers', {
    method: 'POST',
    body: {
      ...providerInput,
      name: 'Local custom provider',
      kind: 'custom',
      baseUrl: 'http://127.0.0.1:8080/v1',
      isActive: false,
    },
  });
  assert.equal(secondResult.status, 201, secondResult.text);
  const second = secondResult.body.provider;
  assert.equal(second.isActive, false);
  const secondSecret = app.db.prepare('SELECT api_key_ciphertext FROM providers WHERE id = ?').get(second.id).api_key_ciphertext;
  assert.notEqual(secondSecret, firstSecret, 'random IVs must produce different ciphertext');

  const activated = await alice.api(`/api/providers/${second.id}/activate`, { method: 'POST' });
  assert.equal(activated.status, 200, activated.text);
  assert.equal(activated.body.provider.isActive, true);
  let list = (await alice.api('/api/providers')).body;
  assert.equal(list.activeProviderId, second.id);
  assert.equal(list.providers.filter((provider) => provider.isActive).length, 1);
  assert.equal(list.providers.find((provider) => provider.id === first.id).isActive, false);

  const patched = await alice.api(`/api/providers/${first.id}`, {
    method: 'PATCH', body: { name: 'Renamed provider', model: 'image-model-v2' },
  });
  assert.equal(patched.status, 200, patched.text);
  assert.equal(patched.body.provider.name, 'Renamed provider');
  assert.equal(patched.body.provider.hasApiKey, true, 'omitting apiKey preserves the encrypted value');
  const removedKey = await alice.api(`/api/providers/${first.id}`, {
    method: 'PATCH', body: { apiKey: '' },
  });
  assert.equal(removedKey.body.provider.hasApiKey, false);
  assert.equal('apiKey' in removedKey.body.provider, false);

  assertError(await bob.api(`/api/providers/${first.id}`, {
    method: 'PATCH', body: { name: 'Stolen' },
  }), 404, 'PROVIDER_NOT_FOUND');
  assertError(await bob.api(`/api/providers/${first.id}/activate`, { method: 'POST' }), 404, 'PROVIDER_NOT_FOUND');
  assertError(await bob.api(`/api/providers/${first.id}`, { method: 'DELETE' }), 404, 'PROVIDER_NOT_FOUND');
  assert.deepEqual((await bob.api('/api/providers')).body.providers, []);

  const deleted = await alice.api(`/api/providers/${second.id}`, { method: 'DELETE' });
  assert.equal(deleted.status, 200, deleted.text);
  assert.equal(deleted.body.activeProviderId, first.id);
  list = (await alice.api('/api/providers')).body;
  assert.equal(list.activeProviderId, first.id);
  assert.equal(list.providers.length, 1);
  assert.doesNotMatch(JSON.stringify(list), /sk-super-secret-key|api_key_ciphertext/);
  const finalDelete = await alice.api(`/api/providers/${first.id}`, { method: 'DELETE' });
  assert.equal(finalDelete.body.activeProviderId, null);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM providers WHERE user_id = ?').get(aliceUser.id).count, 0);

  app.ctx.allowLocalHttp = false;
  assertError(await alice.api('/api/providers', {
    method: 'POST', body: { ...providerInput, baseUrl: 'http://localhost:8080' },
  }), 400, 'VALIDATION_ERROR');
});

test('credits start at zero and internal transactional entries remain user isolated', async (t) => {
  const { app, base } = await fixture(t);
  const alice = makeClient(base);
  const bob = makeClient(base);
  const user = await register(alice, 'alice@example.com');
  const bobUser = await register(bob, 'bob@example.com', { name: 'Bob' });
  const initial = await alice.api('/api/credits');
  assert.deepEqual(initial.body, { balance: 0, entries: [], meteringEnabled: false });

  const project = await createProject(alice);
  addCreditEntry(app.db, { userId: user.id, amount: 5, reason: 'test grant' });
  addCreditEntry(app.db, {
    userId: user.id, amount: -2, projectId: project.id, reason: 'test consumption', preventNegativeBalance: true,
  });
  assert.throws(
    () => addCreditEntry(app.db, { userId: user.id, amount: -10, preventNegativeBalance: true }),
    (error) => error.code === 'INSUFFICIENT_CREDITS',
  );
  const result = await alice.api('/api/credits');
  assert.equal(result.body.balance, 3);
  assert.equal(result.body.entries.length, 2);
  assert.equal(result.body.meteringEnabled, false);
  assert.ok(result.body.entries.some((entry) => entry.projectId === project.id && entry.amount === -2));
  assert.deepEqual((await bob.api('/api/credits')).body, { balance: 0, entries: [], meteringEnabled: false });
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM credit_entries WHERE user_id = ?').get(bobUser.id).count, 0);
  assertError(await alice.api('/api/credits', { method: 'POST', body: { amount: 100 } }), 405, 'METHOD_NOT_ALLOWED');
});

test('preferences, password changes and session revocation work across clients', async (t) => {
  const { base } = await fixture(t);
  const firstClient = makeClient(base);
  const secondClient = makeClient(base);
  const user = await register(firstClient);
  const secondLogin = await secondClient.api('/api/auth/login', {
    method: 'POST', body: { email: user.email, password: PASSWORD },
  });
  assert.equal(secondLogin.status, 200);

  const preferences = await firstClient.api('/api/account/preferences', {
    method: 'PATCH', body: { defaultStyle: 'woodcut', notify: false, reducedMotion: true },
  });
  assert.equal(preferences.status, 200, preferences.text);
  assert.deepEqual(preferences.body.user.preferences, { defaultStyle: 'woodcut', notify: false, reducedMotion: true });
  assert.deepEqual((await firstClient.api('/api/auth/me')).body.user.preferences, preferences.body.user.preferences);
  assertError(await firstClient.api('/api/account/preferences', {
    method: 'PATCH', body: { unknown: true },
  }), 400, 'VALIDATION_ERROR');
  assertError(await firstClient.api('/api/account/preferences', {
    method: 'PATCH', body: { notify: 'false' },
  }), 400, 'VALIDATION_ERROR');

  assertError(await firstClient.api('/api/account/password', {
    method: 'POST', body: { currentPassword: 'wrong-current-password', newPassword: NEW_PASSWORD },
  }), 400, 'INVALID_CURRENT_PASSWORD');
  assert.equal((await secondClient.api('/api/auth/me')).status, 200);
  const changed = await firstClient.api('/api/account/password', {
    method: 'POST', body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
  });
  assert.deepEqual(changed.body, { ok: true });
  assert.equal((await firstClient.api('/api/auth/me')).status, 200, 'the current session survives');
  assertError(await secondClient.api('/api/auth/me'), 401, 'AUTH_REQUIRED');
  assertError(await makeClient(base).api('/api/auth/login', {
    method: 'POST', body: { email: user.email, password: PASSWORD },
  }), 401, 'INVALID_CREDENTIALS');
  const newLogin = await makeClient(base).api('/api/auth/login', {
    method: 'POST', body: { email: user.email, password: NEW_PASSWORD },
  });
  assert.equal(newLogin.status, 200, newLogin.text);
});

test('forgot responses hide account existence and reset consumes token and revokes sessions', async (t) => {
  const { app, base, outboxDir } = await fixture(t, { withPublic: true });
  const client = makeClient(base);
  const otherSession = makeClient(base);
  const user = await register(client);
  assert.equal((await otherSession.api('/api/auth/login', {
    method: 'POST', body: { email: user.email, password: PASSWORD },
  })).status, 200);

  const unknown = await makeClient(base).api('/api/auth/forgot', {
    method: 'POST', body: { email: 'unknown@example.com' },
  });
  assert.equal(unknown.status, 202, unknown.text);
  const outboxBefore = await readdir(outboxDir).catch((error) => error.code === 'ENOENT' ? [] : Promise.reject(error));
  assert.deepEqual(outboxBefore, []);
  const known = await makeClient(base).api('/api/auth/forgot', {
    method: 'POST', body: { email: user.email.toUpperCase() },
  });
  assert.equal(known.status, 202, known.text);
  assert.deepEqual(known.body, unknown.body);
  assert.doesNotMatch(known.text, /token|alice@example.com/i);
  const files = await readdir(outboxDir);
  assert.equal(files.length, 1);
  const mail = JSON.parse(await readFile(join(outboxDir, files[0]), 'utf8'));
  assert.equal(mail.to, user.email);
  assert.equal(mail.subject, 'Reset your MUSE password');
  assert.ok(mail.createdAt);
  const resetUrl = new URL(mail.resetUrl);
  assert.equal(resetUrl.pathname, '/');
  assert.equal(resetUrl.hash, '#login');
  const token = resetUrl.searchParams.get('reset');
  assert.ok(token && token.length >= 40);
  const resetPage = await fetch(resetUrl);
  assert.equal(resetPage.status, 200, 'the reset URL opens the SPA index');
  assert.match(await resetPage.text(), /MUSE test/);
  const resetRow = app.db.prepare('SELECT * FROM password_resets WHERE user_id = ?').get(user.id);
  assert.notEqual(resetRow.token_hash, token);
  assert.match(resetRow.token_hash, /^[a-f0-9]{64}$/);
  assert.equal(new Date(resetRow.expires_at) - new Date(resetRow.created_at), 30 * 60 * 1000);

  assertError(await makeClient(base).api('/api/auth/reset', {
    method: 'POST', body: { token: 'not-a-valid-reset-token', password: NEW_PASSWORD },
  }), 400, 'INVALID_RESET_TOKEN');
  assertError(await makeClient(base).api('/api/auth/reset', {
    method: 'POST', body: { token, password: 'short' },
  }), 400, 'VALIDATION_ERROR');
  assert.equal((await client.api('/api/auth/me')).status, 200);
  const reset = await makeClient(base).api('/api/auth/reset', {
    method: 'POST', body: { token, password: NEW_PASSWORD },
  });
  assert.deepEqual(reset.body, { ok: true });
  assert.match(reset.setCookie, /Max-Age=0/i);
  assertError(await client.api('/api/auth/me'), 401, 'AUTH_REQUIRED');
  assertError(await otherSession.api('/api/auth/me'), 401, 'AUTH_REQUIRED');
  assert.ok(resetRow.consumed_at === null);
  assert.ok(app.db.prepare('SELECT consumed_at FROM password_resets WHERE id = ?').get(resetRow.id).consumed_at);
  assertError(await makeClient(base).api('/api/auth/reset', {
    method: 'POST', body: { token, password: NEW_PASSWORD },
  }), 400, 'INVALID_RESET_TOKEN');
  assertError(await makeClient(base).api('/api/auth/login', {
    method: 'POST', body: { email: user.email, password: PASSWORD },
  }), 401, 'INVALID_CREDENTIALS');
  assert.equal((await makeClient(base).api('/api/auth/login', {
    method: 'POST', body: { email: user.email, password: NEW_PASSWORD },
  })).status, 200);
});

test('account deletion verifies confirmation and cascades user data and sessions', async (t) => {
  const { app, base } = await fixture(t);
  const client = makeClient(base);
  const otherSession = makeClient(base);
  const user = await register(client);
  const project = await createProject(client);
  assert.equal((await client.api('/api/providers', { method: 'POST', body: providerInput })).status, 201);
  assert.equal((await otherSession.api('/api/auth/login', {
    method: 'POST', body: { email: user.email, password: PASSWORD },
  })).status, 200);
  assertError(await client.api('/api/account', {
    method: 'DELETE', body: { email: 'wrong@example.com', password: PASSWORD },
  }), 400, 'ACCOUNT_CONFIRMATION_FAILED');
  assert.equal((await otherSession.api('/api/auth/me')).status, 200);
  const deleted = await client.api('/api/account', {
    method: 'DELETE', body: { email: user.email.toUpperCase(), password: PASSWORD },
  });
  assert.deepEqual(deleted.body, { ok: true });
  assert.match(deleted.setCookie, /Max-Age=0/i);
  assertError(await client.api('/api/auth/me'), 401, 'AUTH_REQUIRED');
  assertError(await otherSession.api('/api/auth/me'), 401, 'AUTH_REQUIRED');
  for (const table of ['users', 'sessions', 'projects', 'generation_tasks', 'providers', 'credit_entries', 'password_resets']) {
    assert.equal(app.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count, 0, table);
  }
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM projects WHERE id = ?').get(project.id).count, 0);
  assertError(await makeClient(base).api('/api/auth/login', {
    method: 'POST', body: { email: user.email, password: PASSWORD },
  }), 401, 'INVALID_CREDENTIALS');
});

test('CSRF, Origin, JSON type and 1 MB body limits return consistent errors', async (t) => {
  const { base } = await fixture(t);
  const client = makeClient(base);
  const credentials = { email: 'alice@example.com', password: PASSWORD };
  assertError(await client.api('/api/auth/register', {
    method: 'POST', body: credentials, csrf: false,
  }), 403, 'CSRF_REJECTED');
  assertError(await client.api('/api/auth/register', {
    method: 'POST', body: credentials, headers: { Origin: 'http://evil.example' },
  }), 403, 'ORIGIN_REJECTED');
  assertError(await client.api('/api/auth/register', {
    method: 'POST', body: credentials, headers: { Origin: base.replace('http:', 'https:') },
  }), 403, 'ORIGIN_REJECTED');
  const accepted = await client.api('/api/auth/register', {
    method: 'POST', body: credentials, headers: { Origin: base },
  });
  assert.equal(accepted.status, 201, accepted.text);

  assertError(await client.api('/api/auth/login', {
    method: 'POST', rawBody: '{', headers: { 'Content-Type': 'application/json' },
  }), 400, 'INVALID_JSON');
  assertError(await client.api('/api/auth/login', {
    method: 'POST', rawBody: JSON.stringify(credentials), headers: { 'Content-Type': 'text/plain' },
  }), 415, 'UNSUPPORTED_MEDIA_TYPE');
  assertError(await client.api('/api/auth/login', {
    method: 'POST', rawBody: '[]', headers: { 'Content-Type': 'application/json' },
  }), 400, 'INVALID_JSON');
  assertError(await client.api('/api/auth/login', {
    method: 'POST', body: { email: 'alice@example.com', password: PASSWORD, padding: 'x'.repeat(1024 * 1024) },
  }), 413, 'JSON_BODY_TOO_LARGE');
  assert.deepEqual((await client.api('/api/health')).body, { ok: true });
});

test('file database persists accounts and encrypted provider configuration', async (t) => {
  const firstFixture = await fixture(t, { fileDatabase: true });
  const client = makeClient(firstFixture.base);
  const user = await register(client);
  const provider = await client.api('/api/providers', { method: 'POST', body: providerInput });
  assert.equal(provider.status, 201, provider.text);
  await firstFixture.app.close();

  const reopened = createApp({
    dbPath: join(firstFixture.dataDir, 'muse.db'),
    dataDir: firstFixture.dataDir,
    outboxDir: firstFixture.outboxDir,
    publicDir: firstFixture.publicDir,
  });
  firstFixture.app = reopened;
  await new Promise((resolveListen, rejectListen) => {
    reopened.server.once('error', rejectListen);
    reopened.server.listen(0, '127.0.0.1', resolveListen);
  });
  const reopenedBase = `http://127.0.0.1:${reopened.server.address().port}`;
  const reopenedClient = makeClient(reopenedBase);
  const login = await reopenedClient.api('/api/auth/login', {
    method: 'POST', body: { email: user.email, password: PASSWORD },
  });
  assert.equal(login.status, 200, login.text);
  const providers = await reopenedClient.api('/api/providers');
  assert.equal(providers.body.providers.length, 1);
  assert.equal(providers.body.providers[0].hasApiKey, true);
  assert.doesNotMatch(providers.text, /sk-super-secret-key|ciphertext/);
  const migrations = reopened.db.prepare('SELECT version FROM schema_migrations ORDER BY version').all();
  assert.deepEqual(migrations.map((migration) => migration.version), [1, 2, 3]);
});
