import { randomUUID } from 'node:crypto';
import { authenticate } from './auth.mjs';
import {
  assetFromRow,
  creditFromRow,
  nowIso,
  projectFromRow,
  providerFromRow,
  taskFromRow,
  transaction,
} from './database.mjs';
import { HttpError, readJson, sendJson } from './http.mjs';
import { encryptSecret } from './security.mjs';
import { generationPlan, providerKeyMetadata } from './generation.mjs';

const PROVIDER_KINDS = new Set(['openai', 'azure-openai', 'stability', 'replicate', 'custom']);
const PROVIDER_FIELDS = new Set(['name', 'kind', 'baseUrl', 'model', 'apiKey', 'isActive']);
const LOCAL_HTTP_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const PROJECT_SELECT = `
  SELECT p.*,
    (SELECT COUNT(*) FROM generation_tasks t WHERE t.project_id = p.id AND t.user_id = p.user_id) AS task_count,
    (SELECT COUNT(*) FROM assets a WHERE a.project_id = p.id AND a.user_id = p.user_id) AS asset_count
  FROM projects p
`;

function validation(message) {
  return new HttpError(400, 'VALIDATION_ERROR', message);
}

function notFound(resource) {
  return new HttpError(404, `${resource}_NOT_FOUND`, `${resource.toLowerCase().replace('_', ' ')} not found.`);
}

function parsePrompt(value, fallback) {
  const prompt = value === undefined ? fallback : value;
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.trim().length > 4000) {
    throw validation('prompt must be a string of 1 to 4000 characters.');
  }
  return prompt.trim();
}

function parseTitle(value, prompt) {
  if (value === undefined) return [...prompt].slice(0, 28).join('');
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 120) {
    throw validation('title must be a string of 1 to 120 characters.');
  }
  return value.trim();
}

function parseStyle(value, fallback = '') {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.trim().length > 60) {
    throw validation('style must be a string of at most 60 characters.');
  }
  return value.trim();
}

function getProject(ctx, userId, projectId) {
  const row = ctx.db.prepare(`${PROJECT_SELECT} WHERE p.id = ? AND p.user_id = ?`).get(projectId, userId);
  if (!row) throw notFound('PROJECT');
  return row;
}

function getTask(ctx, userId, taskId) {
  const row = ctx.db.prepare('SELECT * FROM generation_tasks WHERE id = ? AND user_id = ?').get(taskId, userId);
  if (!row) throw notFound('TASK');
  return row;
}

function getProvider(ctx, userId, providerId) {
  const row = ctx.db.prepare('SELECT * FROM providers WHERE id = ? AND user_id = ?').get(providerId, userId);
  if (!row) throw notFound('PROVIDER');
  return row;
}

export function listProjects(req, res, ctx, _params, url) {
  const auth = authenticate(req, ctx.db);
  const clauses = ['p.user_id = ?'];
  const values = [auth.user.id];
  const query = (url.searchParams.get('query') || '').trim();
  if (query.length > 200) throw validation('query must be at most 200 characters.');
  if (query) {
    const escaped = query.replace(/[\\%_]/g, '\\$&');
    const pattern = `%${escaped}%`;
    clauses.push("(p.title LIKE ? ESCAPE '\\' OR p.prompt LIKE ? ESCAPE '\\' OR p.style LIKE ? ESCAPE '\\')");
    values.push(pattern, pattern, pattern);
  }
  const favorite = url.searchParams.get('favorite');
  if (favorite !== null && favorite !== '') {
    if (!['0', '1', 'false', 'true'].includes(favorite)) throw validation('favorite must be true, false, 1 or 0.');
    clauses.push('p.favorite = ?');
    values.push(favorite === '1' || favorite === 'true' ? 1 : 0);
  }
  const rows = ctx.db.prepare(`
    ${PROJECT_SELECT} WHERE ${clauses.join(' AND ')}
    ORDER BY p.updated_at DESC, p.id DESC
  `).all(...values);
  sendJson(res, 200, { projects: rows.map(projectFromRow) });
}

function insertProject(ctx, userId, prompt, title, style) {
  const now = nowIso();
  const project = {
    id: randomUUID(),
    user_id: userId,
    title,
    prompt,
    style,
    favorite: 0,
    created_at: now,
    updated_at: now,
    task_count: 0,
    asset_count: 0,
  };
  ctx.db.prepare(`
    INSERT INTO projects (id, user_id, title, prompt, style, favorite, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(project.id, userId, title, prompt, style, 0, now, now);
  return project;
}

export async function createProject(req, res, ctx) {
  const auth = authenticate(req, ctx.db);
  const body = await readJson(req);
  const prompt = parsePrompt(body.prompt);
  const title = parseTitle(body.title, prompt);
  const style = parseStyle(body.style);
  const project = insertProject(ctx, auth.user.id, prompt, title, style);
  sendJson(res, 201, { project: projectFromRow(project) });
}

export function projectDetail(req, res, ctx, params) {
  const auth = authenticate(req, ctx.db);
  const project = getProject(ctx, auth.user.id, params.id);
  const tasks = ctx.db.prepare(`
    SELECT * FROM generation_tasks WHERE project_id = ? AND user_id = ?
    ORDER BY created_at DESC, id DESC
  `).all(params.id, auth.user.id);
  const assets = ctx.db.prepare(`
    SELECT * FROM assets WHERE project_id = ? AND user_id = ?
    ORDER BY created_at DESC, id DESC
  `).all(params.id, auth.user.id);
  sendJson(res, 200, {
    project: projectFromRow(project),
    tasks: tasks.map(taskFromRow),
    assets: assets.map(assetFromRow),
  });
}

export async function updateProject(req, res, ctx, params) {
  const auth = authenticate(req, ctx.db);
  getProject(ctx, auth.user.id, params.id);
  const body = await readJson(req);
  const keys = Object.keys(body);
  if (!keys.length || keys.some((key) => !['title', 'favorite'].includes(key))) {
    throw validation('Only title and favorite can be updated.');
  }
  if (Object.hasOwn(body, 'favorite') && typeof body.favorite !== 'boolean') {
    throw validation('favorite must be a boolean.');
  }
  const title = Object.hasOwn(body, 'title') ? parseTitle(body.title) : null;
  const favorite = Object.hasOwn(body, 'favorite') ? (body.favorite ? 1 : 0) : null;
  const now = nowIso();
  ctx.db.prepare(`
    UPDATE projects SET
      title = COALESCE(?, title),
      favorite = COALESCE(?, favorite),
      updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(title, favorite, now, params.id, auth.user.id);
  sendJson(res, 200, { project: projectFromRow(getProject(ctx, auth.user.id, params.id)) });
}

export function deleteProject(req, res, ctx, params) {
  const auth = authenticate(req, ctx.db);
  const result = ctx.db.prepare('DELETE FROM projects WHERE id = ? AND user_id = ?').run(params.id, auth.user.id);
  if (!result.changes) throw notFound('PROJECT');
  sendJson(res, 200, { ok: true });
}

export function listTasks(req, res, ctx, _params, url) {
  const auth = authenticate(req, ctx.db);
  const text = url.searchParams.get('limit') || '50';
  if (!/^\d+$/.test(text)) throw validation('limit must be an integer from 1 to 100.');
  const limit = Number(text);
  if (limit < 1 || limit > 100) throw validation('limit must be an integer from 1 to 100.');
  const tasks = ctx.db.prepare(`
    SELECT * FROM generation_tasks WHERE user_id = ?
    ORDER BY created_at DESC, id DESC LIMIT ?
  `).all(auth.user.id, limit);
  sendJson(res, 200, { tasks: tasks.map(taskFromRow) });
}

function parseIdempotencyKey(req, body = {}) {
  const header = req.headers['idempotency-key'];
  const value = header !== undefined ? header : body.idempotencyKey;
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 200 || /[\u0000-\u0020\u007f]/.test(value.trim())) {
    throw validation('idempotencyKey must be 1 to 200 printable characters without spaces.');
  }
  return value.trim();
}

function taskBlockState(ctx, userId) {
  const active = ctx.db.prepare('SELECT * FROM providers WHERE user_id = ? AND is_active = 1').get(userId);
  return generationPlan(active, ctx);
}

function insertTask(ctx, userId, project, prompt, style, key, attempt = 1, retryOf = null) {
  const now = nowIso();
  const blockState = taskBlockState(ctx, userId);
  const task = {
    id: randomUUID(),
    user_id: userId,
    project_id: project.id,
    provider_id: blockState.providerId,
    prompt,
    style,
    status: blockState.status,
    error_code: blockState.errorCode,
    error_message: blockState.errorMessage,
    idempotency_key: key,
    attempt,
    retry_of: retryOf,
    created_at: now,
    updated_at: now,
  };
  ctx.db.prepare(`
    INSERT INTO generation_tasks
      (id, user_id, project_id, provider_id, prompt, style, status, error_code, error_message, idempotency_key, attempt, retry_of, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    task.id, task.user_id, task.project_id, task.provider_id, task.prompt, task.style, task.status,
    task.error_code, task.error_message, task.idempotency_key, task.attempt, task.retry_of, now, now,
  );
  return task;
}

export async function createTask(req, res, ctx) {
  const auth = authenticate(req, ctx.db);
  const body = await readJson(req);
  if (typeof body.projectId !== 'string' || !body.projectId) throw validation('projectId is required.');
  const project = getProject(ctx, auth.user.id, body.projectId);
  const prompt = parsePrompt(body.prompt, project.prompt);
  const style = parseStyle(body.style, project.style);
  const key = parseIdempotencyKey(req, body);
  if (key) {
    const existing = ctx.db.prepare('SELECT * FROM generation_tasks WHERE user_id = ? AND idempotency_key = ?').get(auth.user.id, key);
    if (existing) {
      sendJson(res, 200, { task: taskFromRow(existing) });
      return;
    }
  }
  let task;
  try {
    task = insertTask(ctx, auth.user.id, project, prompt, style, key);
  } catch (error) {
    if (key && /UNIQUE constraint failed: generation_tasks\.user_id, generation_tasks\.idempotency_key/.test(error.message)) {
      const existing = ctx.db.prepare('SELECT * FROM generation_tasks WHERE user_id = ? AND idempotency_key = ?').get(auth.user.id, key);
      sendJson(res, 200, { task: taskFromRow(existing) });
      return;
    }
    throw error;
  }
  sendJson(res, 201, { task: taskFromRow(task) });
  if (task.status === 'queued') ctx.generation.schedule(task.id);
}

export async function createCreation(req, res, ctx) {
  const auth = authenticate(req, ctx.db);
  const body = await readJson(req);
  const key = parseIdempotencyKey(req, body);
  if (key) {
    const existing = ctx.db.prepare('SELECT * FROM generation_tasks WHERE user_id = ? AND idempotency_key = ?').get(auth.user.id, key);
    if (existing) {
      const project = getProject(ctx, auth.user.id, existing.project_id);
      sendJson(res, 200, { project: projectFromRow(project), task: taskFromRow(existing) });
      return;
    }
  }
  const prompt = parsePrompt(body.prompt);
  const title = parseTitle(body.title, prompt);
  const style = parseStyle(body.style);
  let task;
  try {
    transaction(ctx.db, () => {
      const project = insertProject(ctx, auth.user.id, prompt, title, style);
      task = insertTask(ctx, auth.user.id, project, prompt, style, key);
    });
  } catch (error) {
    if (key && /UNIQUE constraint failed: generation_tasks\.user_id, generation_tasks\.idempotency_key/.test(error.message)) {
      const existing = ctx.db.prepare('SELECT * FROM generation_tasks WHERE user_id = ? AND idempotency_key = ?').get(auth.user.id, key);
      if (existing) {
        const project = getProject(ctx, auth.user.id, existing.project_id);
        sendJson(res, 200, { project: projectFromRow(project), task: taskFromRow(existing) });
        return;
      }
    }
    throw error;
  }
  const project = getProject(ctx, auth.user.id, task.project_id);
  sendJson(res, 201, { project: projectFromRow(project), task: taskFromRow(task) });
  if (task.status === 'queued') ctx.generation.schedule(task.id);
}

export async function retryTask(req, res, ctx, params) {
  const auth = authenticate(req, ctx.db);
  const original = getTask(ctx, auth.user.id, params.id);
  let body = {};
  if (Number(req.headers['content-length']) > 0 || req.headers['transfer-encoding']) body = await readJson(req);
  const key = parseIdempotencyKey(req, body);
  if (key) {
    const existing = ctx.db.prepare('SELECT * FROM generation_tasks WHERE user_id = ? AND idempotency_key = ?').get(auth.user.id, key);
    if (existing) {
      sendJson(res, 200, { task: taskFromRow(existing) });
      return;
    }
  }
  const project = getProject(ctx, auth.user.id, original.project_id);
  const rootId = original.retry_of || original.id;
  const maxAttempt = ctx.db.prepare(`
    SELECT COALESCE(MAX(attempt), 0) AS value FROM generation_tasks
    WHERE user_id = ? AND (id = ? OR retry_of = ?)
  `).get(auth.user.id, rootId, rootId).value;
  const task = insertTask(ctx, auth.user.id, project, original.prompt, original.style, key, Number(maxAttempt) + 1, rootId);
  sendJson(res, 201, { task: taskFromRow(task) });
  if (task.status === 'queued') ctx.generation.schedule(task.id);
}

function providerName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 60) {
    throw validation('name must be a string of 1 to 60 characters.');
  }
  return value.trim();
}

function providerKind(value) {
  if (typeof value !== 'string' || !PROVIDER_KINDS.has(value)) {
    throw validation(`kind must be one of: ${[...PROVIDER_KINDS].join(', ')}.`);
  }
  return value;
}

function providerModel(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 120) {
    throw validation('model must be a string of 1 to 120 characters.');
  }
  return value.trim();
}

function providerBaseUrl(ctx, value) {
  if (typeof value !== 'string' || value.length > 2048) throw validation('baseUrl must be a valid HTTPS URL.');
  let url;
  try {
    url = new URL(value);
  } catch {
    throw validation('baseUrl must be a valid HTTPS URL.');
  }
  const localHttp = url.protocol === 'http:' && ctx.allowLocalHttp && LOCAL_HTTP_HOSTS.has(url.hostname);
  if ((url.protocol !== 'https:' && !localHttp) || url.username || url.password || url.search || url.hash) {
    throw validation('baseUrl must use HTTPS; local HTTP is allowed only for loopback development hosts.');
  }
  return url.toString();
}

function providerActive(value) {
  if (value !== undefined && typeof value !== 'boolean') throw validation('isActive must be a boolean.');
  return value === true;
}

function providerCiphertext(ctx, value, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > 1000) throw validation('apiKey must be a string of at most 1000 characters.');
  return value === '' ? null : encryptSecret(value, ctx.dataKey);
}

function serializeProvider(ctx, row) {
  return { ...providerFromRow(row), ...providerKeyMetadata(row, ctx.env) };
}

export function listProviders(req, res, ctx) {
  const auth = authenticate(req, ctx.db);
  const rows = ctx.db.prepare(`
    SELECT * FROM providers WHERE user_id = ?
    ORDER BY is_active DESC, created_at DESC, id DESC
  `).all(auth.user.id);
  const active = rows.find((row) => row.is_active === 1);
  sendJson(res, 200, { providers: rows.map((row) => serializeProvider(ctx, row)), activeProviderId: active?.id || null });
}

export async function createProvider(req, res, ctx) {
  const auth = authenticate(req, ctx.db);
  const body = await readJson(req);
  const name = providerName(body.name);
  const kind = providerKind(body.kind);
  const baseUrl = providerBaseUrl(ctx, body.baseUrl);
  const model = providerModel(body.model);
  const requestedActive = providerActive(body.isActive);
  const ciphertext = providerCiphertext(ctx, body.apiKey, null);
  const id = randomUUID();
  const now = nowIso();
  transaction(ctx.db, () => {
    const count = ctx.db.prepare('SELECT COUNT(*) AS count FROM providers WHERE user_id = ?').get(auth.user.id).count;
    const active = requestedActive || count === 0 ? 1 : 0;
    if (active) ctx.db.prepare('UPDATE providers SET is_active = 0 WHERE user_id = ?').run(auth.user.id);
    ctx.db.prepare(`
      INSERT INTO providers (id, user_id, name, kind, base_url, model, api_key_ciphertext, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, auth.user.id, name, kind, baseUrl, model, ciphertext, active, now, now);
  });
  sendJson(res, 201, { provider: serializeProvider(ctx, getProvider(ctx, auth.user.id, id)) });
}

export async function updateProvider(req, res, ctx, params) {
  const auth = authenticate(req, ctx.db);
  const current = getProvider(ctx, auth.user.id, params.id);
  const body = await readJson(req);
  const keys = Object.keys(body);
  if (!keys.length || keys.some((key) => !PROVIDER_FIELDS.has(key))) {
    throw validation('Only provider configuration fields can be updated.');
  }
  const name = Object.hasOwn(body, 'name') ? providerName(body.name) : current.name;
  const kind = Object.hasOwn(body, 'kind') ? providerKind(body.kind) : current.kind;
  const baseUrl = Object.hasOwn(body, 'baseUrl') ? providerBaseUrl(ctx, body.baseUrl) : current.base_url;
  const model = Object.hasOwn(body, 'model') ? providerModel(body.model) : current.model;
  const ciphertext = providerCiphertext(ctx, body.apiKey, current.api_key_ciphertext);
  const active = Object.hasOwn(body, 'isActive') ? providerActive(body.isActive) : Boolean(current.is_active);
  const now = nowIso();
  transaction(ctx.db, () => {
    if (active) ctx.db.prepare('UPDATE providers SET is_active = 0 WHERE user_id = ?').run(auth.user.id);
    ctx.db.prepare(`
      UPDATE providers SET name = ?, kind = ?, base_url = ?, model = ?, api_key_ciphertext = ?, is_active = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(name, kind, baseUrl, model, ciphertext, active ? 1 : 0, now, params.id, auth.user.id);
  });
  sendJson(res, 200, { provider: serializeProvider(ctx, getProvider(ctx, auth.user.id, params.id)) });
}

export function deleteProvider(req, res, ctx, params) {
  const auth = authenticate(req, ctx.db);
  const current = getProvider(ctx, auth.user.id, params.id);
  let activeProviderId = null;
  transaction(ctx.db, () => {
    ctx.db.prepare('DELETE FROM providers WHERE id = ? AND user_id = ?').run(params.id, auth.user.id);
    if (current.is_active) {
      const next = ctx.db.prepare(`
        SELECT id FROM providers WHERE user_id = ?
        ORDER BY created_at DESC, id DESC LIMIT 1
      `).get(auth.user.id);
      if (next) {
        activeProviderId = next.id;
        ctx.db.prepare('UPDATE providers SET is_active = 1, updated_at = ? WHERE id = ? AND user_id = ?').run(nowIso(), next.id, auth.user.id);
      }
    }
  });
  sendJson(res, 200, { ok: true, activeProviderId });
}

export function activateProvider(req, res, ctx, params) {
  const auth = authenticate(req, ctx.db);
  getProvider(ctx, auth.user.id, params.id);
  transaction(ctx.db, () => {
    ctx.db.prepare('UPDATE providers SET is_active = 0 WHERE user_id = ?').run(auth.user.id);
    ctx.db.prepare('UPDATE providers SET is_active = 1, updated_at = ? WHERE id = ? AND user_id = ?').run(nowIso(), params.id, auth.user.id);
  });
  sendJson(res, 200, { provider: serializeProvider(ctx, getProvider(ctx, auth.user.id, params.id)) });
}

export function credits(req, res, ctx) {
  const auth = authenticate(req, ctx.db);
  const balance = ctx.db.prepare('SELECT COALESCE(SUM(amount), 0) AS balance FROM credit_entries WHERE user_id = ?').get(auth.user.id).balance;
  const entries = ctx.db.prepare(`
    SELECT * FROM credit_entries WHERE user_id = ? ORDER BY created_at DESC, id DESC
  `).all(auth.user.id);
  sendJson(res, 200, {
    balance: Number(balance),
    entries: entries.map(creditFromRow),
    meteringEnabled: false,
  });
}
