import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { nowIso, transaction } from './database.mjs';
import { decryptSecret } from './security.mjs';

export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 300_000;
const USER_AGENT = 'MUSE-Local-MVP/1.0';
const GATEWAYS = Object.freeze([
  {
    id: 'cphone',
    hostname: 'api.cphone.vip',
    path: '/v1',
    envKeyName: 'TEST_API_KEY',
    models: new Set(['gpt-image-2.5', 'gpt-image-2.5-sunburst']),
  },
  {
    id: 'volcengine',
    hostname: 'ark.cn-beijing.volces.com',
    path: '/api/v3',
    envKeyName: 'VOLCENGINE_API_KEY',
    models: new Set(['doubao-seedream-5-0-260128', 'doubao-seedream-5-0-pro-260628']),
  },
]);

class GenerationError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function adapterForProvider(provider) {
  if (!provider) return null;
  let url;
  try {
    url = new URL(provider.base_url);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.search || url.hash) return null;
  const path = url.pathname.replace(/\/+$/, '');
  const gateway = GATEWAYS.find((candidate) => (
    candidate.hostname === url.hostname.toLowerCase()
    && candidate.path === path
    && candidate.models.has(provider.model)
  ));
  return gateway ? { id: gateway.id, baseUrl: `https://${gateway.hostname}${gateway.path}`, envKeyName: gateway.envKeyName } : null;
}

export function providerKeyMetadata(provider, env = process.env) {
  const adapter = adapterForProvider(provider);
  const environmentReady = Boolean(
    adapter
    && typeof env[adapter.envKeyName] === 'string'
    && env[adapter.envKeyName].trim(),
  );
  const keySource = provider?.api_key_ciphertext ? 'encrypted' : environmentReady ? 'environment' : null;
  return {
    adapter: adapter?.id || null,
    keyReady: Boolean(keySource),
    keySource,
    envKeyName: adapter?.envKeyName || null,
  };
}

export function generationPlan(provider, ctx) {
  if (!provider) {
    return { status: 'blocked', errorCode: 'PROVIDER_NOT_CONFIGURED', errorMessage: 'No active provider is configured.', providerId: null };
  }
  const adapter = adapterForProvider(provider);
  if (!adapter) {
    return { status: 'blocked', errorCode: 'ADAPTER_NOT_IMPLEMENTED', errorMessage: 'This provider has no supported generation adapter.', providerId: provider.id };
  }
  const key = providerKeyMetadata(provider, ctx.env);
  if (!key.keyReady) {
    return { status: 'blocked', errorCode: 'PROVIDER_KEY_MISSING', errorMessage: `Configure an encrypted key or ${adapter.envKeyName}.`, providerId: provider.id };
  }
  return { status: 'queued', errorCode: null, errorMessage: null, providerId: provider.id };
}

function providerKey(provider, ctx) {
  if (provider.api_key_ciphertext) return decryptSecret(provider.api_key_ciphertext, ctx.dataKey);
  const adapter = adapterForProvider(provider);
  if (!adapter) return null;
  const value = ctx.env[adapter.envKeyName];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

async function fetchWithTimeout(ctx, url, options, signal, failureCode, failureMessage) {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), ctx.generationTimeoutMs ?? REQUEST_TIMEOUT_MS);
  timer.unref?.();
  const combined = AbortSignal.any([signal, timeout.signal]);
  try {
    return await ctx.fetchImpl(url, { ...options, signal: combined });
  } catch (error) {
    if (timeout.signal.aborted) throw new GenerationError(failureCode, 'The request timed out.');
    if (signal.aborted) throw error;
    if (error instanceof GenerationError) throw error;
    throw new GenerationError(failureCode, failureMessage);
  } finally {
    clearTimeout(timer);
  }
}

async function requestGeneration(ctx, provider, task, key, signal) {
  const adapter = adapterForProvider(provider);
  const prompt = task.style ? `${task.prompt}\n\nStyle: ${task.style}` : task.prompt;
  const body = adapter.id === 'cphone'
    ? { model: provider.model, prompt, size: '1024x1024', quality: 'medium', n: 1 }
    : { model: provider.model, prompt, size: '2K', watermark: false };
  const response = await fetchWithTimeout(ctx, `${adapter.baseUrl}/images/generations`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': USER_AGENT,
    },
    body: JSON.stringify(body),
  }, signal, 'PROVIDER_REQUEST_FAILED', 'The generation provider could not be reached.');
  if (!response.ok) throw new GenerationError('PROVIDER_REQUEST_FAILED', `Provider returned HTTP ${response.status}.`);
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new GenerationError('INVALID_PROVIDER_RESPONSE', 'Provider returned invalid JSON.');
  }
  if (!payload || !Array.isArray(payload.data) || payload.data.length === 0) {
    throw new GenerationError('INVALID_PROVIDER_RESPONSE', 'Provider returned no image data.');
  }
  return payload.data;
}

async function readLimitedBody(response, maxBytes) {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new GenerationError('IMAGE_TOO_LARGE', 'The generated image exceeds 25 MiB.');
  if (!response.body) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) throw new GenerationError('IMAGE_TOO_LARGE', 'The generated image exceeds 25 MiB.');
    return buffer;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw new GenerationError('IMAGE_TOO_LARGE', 'The generated image exceeds 25 MiB.');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, size);
}

async function downloadImage(ctx, url, signal) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new GenerationError('INVALID_PROVIDER_RESPONSE', 'Provider returned an invalid image URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new GenerationError('INVALID_PROVIDER_RESPONSE', 'Provider returned a non-HTTPS image URL.');
  }
  const response = await fetchWithTimeout(ctx, parsed.toString(), {
    method: 'GET',
    headers: { Accept: 'image/png,image/jpeg,image/webp', 'User-Agent': USER_AGENT },
  }, signal, 'IMAGE_DOWNLOAD_FAILED', 'The generated image could not be downloaded.');
  if (!response.ok) throw new GenerationError('IMAGE_DOWNLOAD_FAILED', `Image download returned HTTP ${response.status}.`);
  try {
    return {
      bytes: await readLimitedBody(response, MAX_IMAGE_BYTES),
      declaredMime: String(response.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase(),
    };
  } catch (error) {
    if (error instanceof GenerationError) throw error;
    throw new GenerationError('IMAGE_DOWNLOAD_FAILED', 'The generated image could not be read.');
  }
}

function decodeBase64Image(value) {
  if (typeof value !== 'string' || !value.length || value.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 4) {
    throw new GenerationError('INVALID_PROVIDER_RESPONSE', 'Provider returned invalid base64 image data.');
  }
  if (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new GenerationError('INVALID_PROVIDER_RESPONSE', 'Provider returned invalid base64 image data.');
  }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > MAX_IMAGE_BYTES) throw new GenerationError('IMAGE_TOO_LARGE', 'The generated image exceeds 25 MiB.');
  return { bytes, declaredMime: '' };
}

function validateImage(bytes, declaredMime) {
  let detected = null;
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    detected = { mime: 'image/png', extension: 'png' };
  } else if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    detected = { mime: 'image/jpeg', extension: 'jpg' };
  } else if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    detected = { mime: 'image/webp', extension: 'webp' };
  }
  if (!detected) throw new GenerationError('IMAGE_VALIDATION_FAILED', 'The generated file is not a supported PNG, JPEG or WebP image.');
  if (declaredMime.startsWith('image/') && declaredMime !== detected.mime && declaredMime !== 'image/jpg') {
    throw new GenerationError('IMAGE_VALIDATION_FAILED', 'The image Content-Type does not match its file signature.');
  }
  if (declaredMime === 'image/jpg' && detected.mime !== 'image/jpeg') {
    throw new GenerationError('IMAGE_VALIDATION_FAILED', 'The image Content-Type does not match its file signature.');
  }
  return detected;
}

function markFailed(db, taskId, code, message) {
  db.prepare(`
    UPDATE generation_tasks SET status = 'failed', error_code = ?, error_message = ?, updated_at = ?
    WHERE id = ? AND status IN ('queued', 'running')
  `).run(String(code || 'GENERATION_FAILED').slice(0, 80), String(message || 'Generation failed.').slice(0, 240), nowIso(), taskId);
}

async function runTask(ctx, worker, taskId, writtenPaths) {
  if (worker.closing) return;
  const controller = new AbortController();
  worker.controllers.set(taskId, controller);
  try {
    const task = ctx.db.prepare('SELECT * FROM generation_tasks WHERE id = ?').get(taskId);
    if (!task || task.status !== 'queued') return;
    const claimed = ctx.db.prepare(`
      UPDATE generation_tasks SET status = 'running', error_code = NULL, error_message = NULL, updated_at = ?
      WHERE id = ? AND status = 'queued'
    `).run(nowIso(), taskId);
    if (!claimed.changes) return;
    const provider = task.provider_id ? ctx.db.prepare('SELECT * FROM providers WHERE id = ? AND user_id = ?').get(task.provider_id, task.user_id) : null;
    const plan = generationPlan(provider, ctx);
    if (plan.status !== 'queued') {
      markFailed(ctx.db, taskId, plan.errorCode, plan.errorMessage);
      return;
    }
    let key;
    try {
      key = providerKey(provider, ctx);
    } catch {
      markFailed(ctx.db, taskId, 'PROVIDER_KEY_INVALID', 'The encrypted provider key could not be decrypted.');
      return;
    }
    if (!key) {
      markFailed(ctx.db, taskId, 'PROVIDER_KEY_MISSING', 'The provider key is no longer available.');
      return;
    }

    const results = await requestGeneration(ctx, provider, task, key, controller.signal);
    const assets = [];
    for (const result of results) {
      const image = result && typeof result === 'object' && result.b64_json
        ? decodeBase64Image(result.b64_json)
        : result && typeof result === 'object' && typeof result.url === 'string'
          ? await downloadImage(ctx, result.url, controller.signal)
          : (() => { throw new GenerationError('INVALID_PROVIDER_RESPONSE', 'Provider returned an invalid image entry.'); })();
      const detected = validateImage(image.bytes, image.declaredMime);
      const assetId = randomUUID();
      const root = resolve(ctx.dataDir, 'assets');
      const directory = resolve(root, task.user_id, task.id);
      if (!directory.startsWith(`${root}${sep}`)) {
        throw new GenerationError('IMAGE_STORAGE_FAILED', 'The image storage path is invalid.');
      }
      const filename = `${assetId}.${detected.extension}`;
      const absolutePath = resolve(directory, filename);
      if (!absolutePath.startsWith(`${directory}${sep}`)) {
        throw new GenerationError('IMAGE_STORAGE_FAILED', 'The image storage path is invalid.');
      }
      await mkdir(directory, { recursive: true });
      writtenPaths.push(absolutePath);
      await writeFile(absolutePath, image.bytes, { flag: 'wx' });
      assets.push({
        id: assetId,
        user_id: task.user_id,
        project_id: task.project_id,
        task_id: task.id,
        kind: 'image',
        url: `/api/assets/${assetId}/content`,
        storage_path: relative(ctx.dataDir, absolutePath).split(sep).join('/'),
        mime_type: detected.mime,
        byte_size: image.bytes.length,
        created_at: nowIso(),
      });
    }
    if (!assets.length) throw new GenerationError('INVALID_PROVIDER_RESPONSE', 'Provider returned no images.');
    if (controller.signal.aborted) throw controller.signal.reason;
    const now = nowIso();
    transaction(ctx.db, () => {
      const completed = ctx.db.prepare(`
        UPDATE generation_tasks SET status = 'succeeded', error_code = NULL, error_message = NULL, updated_at = ?
        WHERE id = ? AND status = 'running'
      `).run(now, taskId);
      if (!completed.changes) throw new GenerationError('TASK_STATE_CHANGED', 'The task is no longer active.');
      const insert = ctx.db.prepare(`
        INSERT INTO assets (id, user_id, project_id, task_id, kind, url, storage_path, mime_type, byte_size, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const asset of assets) {
        insert.run(asset.id, asset.user_id, asset.project_id, asset.task_id, asset.kind, asset.url, asset.storage_path, asset.mime_type, asset.byte_size, asset.created_at);
      }
      ctx.db.prepare('UPDATE projects SET updated_at = ? WHERE id = ? AND user_id = ?').run(now, task.project_id, task.user_id);
    });
  } catch (error) {
    await Promise.allSettled(writtenPaths.splice(0).map((path) => unlink(path)));
    if (worker.closing && controller.signal.aborted) {
      ctx.db.prepare("UPDATE generation_tasks SET status = 'queued', error_code = NULL, error_message = NULL, updated_at = ? WHERE id = ? AND status = 'running'").run(nowIso(), taskId);
      return;
    }
    const safe = error instanceof GenerationError
      ? error
      : controller.signal.aborted
        ? new GenerationError('PROVIDER_REQUEST_FAILED', 'The generation request was aborted.')
        : new GenerationError('GENERATION_FAILED', 'Generation or image storage failed.');
    markFailed(ctx.db, taskId, safe.code, safe.message);
  } finally {
    worker.controllers.delete(taskId);
  }
}

export function createGenerationWorker(ctx, {
  enabled = true,
  recover = true,
  fetchImpl = globalThis.fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
} = {}) {
  ctx.fetchImpl = fetchImpl;
  ctx.generationTimeoutMs = timeoutMs;
  const worker = {
    closing: false,
    controllers: new Map(),
    pending: new Map(),
    schedule(taskId) {
      if (!enabled || worker.closing || worker.pending.has(taskId)) return false;
      const promise = Promise.resolve()
        .then(() => runTask(ctx, worker, taskId, []))
        .catch(() => {
          try {
            markFailed(ctx.db, taskId, 'GENERATION_FAILED', 'Generation failed unexpectedly.');
          } catch {
            // The database may already be unavailable; never create an unhandled rejection.
          }
        });
      worker.pending.set(taskId, promise);
      void promise.then(() => worker.pending.delete(taskId));
      return true;
    },
    recover() {
      if (!enabled || worker.closing) return;
      ctx.db.prepare("UPDATE generation_tasks SET status = 'queued', updated_at = ? WHERE status = 'running'").run(nowIso());
      const tasks = ctx.db.prepare("SELECT id FROM generation_tasks WHERE status = 'queued'").all();
      for (const task of tasks) worker.schedule(task.id);
    },
    idle() {
      return Promise.allSettled([...worker.pending.values()]);
    },
    async close() {
      if (worker.closing) {
        await worker.idle();
        return;
      }
      worker.closing = true;
      for (const controller of worker.controllers.values()) controller.abort();
      await worker.idle();
    },
  };
  if (enabled && recover) worker.recover();
  return worker;
}
