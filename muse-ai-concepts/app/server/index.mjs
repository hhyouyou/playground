import { createServer as createHttpServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { handleApi } from './api.mjs';
import { openDatabase } from './database.mjs';
import { createGenerationWorker } from './generation.mjs';
import {
  methodNotAllowed,
  sendError,
  setSecurityHeaders,
} from './http.mjs';
import { loadDataKey } from './security.mjs';

const APP_ROOT = fileURLToPath(new URL('../', import.meta.url));
const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
});

function within(root, candidate) {
  return candidate === root || candidate.startsWith(`${root}${sep}`);
}

function staticError(res, status, message) {
  if (res.writableEnded) return;
  const body = `${message}\n`;
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function serveStatic(req, res, publicDir, url) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    methodNotAllowed(res, ['GET', 'HEAD']);
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    staticError(res, 400, 'Malformed URL path');
    return;
  }
  if (pathname.includes('\0') || pathname.includes('\\') || pathname.split('/').includes('..')) {
    staticError(res, 403, 'Forbidden path');
    return;
  }

  const root = resolve(publicDir);
  const relative = pathname.replace(/^\/+/, '') || 'index.html';
  const candidate = resolve(root, relative);
  if (!within(root, candidate)) {
    staticError(res, 403, 'Forbidden path');
    return;
  }

  let realRoot;
  let realFile;
  let info;
  try {
    [realRoot, realFile] = await Promise.all([realpath(root), realpath(candidate)]);
    if (!within(realRoot, realFile)) {
      staticError(res, 403, 'Forbidden path');
      return;
    }
    info = await stat(realFile);
  } catch {
    staticError(res, 404, 'File not found');
    return;
  }
  if (!info.isFile()) {
    staticError(res, 404, 'File not found');
    return;
  }

  const extension = extname(realFile).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[extension] || 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': extension === '.html' ? 'no-cache' : 'public, max-age=300',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(realFile);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

export function createApp(options = {}) {
  const dataDir = resolve(options.dataDir || resolve(APP_ROOT, 'data'));
  const dbPath = options.dbPath || process.env.MUSE_DB_PATH || resolve(dataDir, 'muse.db');
  const publicDir = resolve(options.publicDir || resolve(APP_ROOT, 'public'));
  const outboxDir = resolve(options.outboxDir || resolve(dataDir, 'outbox'));
  const ctx = {
    db: null,
    dataDir,
    dataKey: loadDataKey(dataDir, options.dataKey),
    env: options.env || process.env,
    outboxDir,
    appOrigin: options.appOrigin || process.env.MUSE_APP_ORIGIN || '',
    allowLocalHttp: options.allowLocalHttp ?? process.env.MUSE_ALLOW_LOCAL_HTTP !== '0',
  };
  ctx.db = openDatabase(dbPath);
  const workerOptions = options.worker === false ? { enabled: false } : (options.worker || {});
  ctx.generation = createGenerationWorker(ctx, {
    enabled: options.workerEnabled ?? workerOptions.enabled ?? true,
    recover: options.recoverTasks ?? workerOptions.recover ?? true,
    fetchImpl: options.fetch || globalThis.fetch,
    timeoutMs: options.generationTimeoutMs,
  });

  const server = createHttpServer((req, res) => {
    setSecurityHeaders(res);
    void (async () => {
      const url = new URL(req.url || '/', 'http://localhost');
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        res.setHeader('Cache-Control', 'no-store');
        await handleApi(req, res, ctx, url);
        return;
      }
      await serveStatic(req, res, publicDir, url);
    })().catch((error) => sendError(res, error));
  });

  let closePromise = null;
  const close = () => {
    if (closePromise) return closePromise;
    closePromise = (async () => {
      const workerClosed = ctx.generation.close();
      try {
        if (server.listening) {
          const closed = new Promise((resolveClose, rejectClose) => {
            server.close((error) => error ? rejectClose(error) : resolveClose());
          });
          server.closeIdleConnections?.();
          await closed;
        }
      } finally {
        await workerClosed;
        ctx.db.close();
      }
    })();
    return closePromise;
  };

  return { server, db: ctx.db, ctx, close };
}

export function createServer(options = {}) {
  return createApp(options);
}

function directExecution() {
  return process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
}

if (directExecution()) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    console.error('PORT must be an integer from 0 to 65535.');
    process.exitCode = 1;
  } else {
    let app;
    try {
      app = createApp();
    } catch (error) {
      console.error(`MUSE failed to initialize: ${error.message}`);
      process.exitCode = 1;
    }
    if (app) {
      app.server.on('error', (error) => {
        console.error(`MUSE server error: ${error.message}`);
        process.exitCode = 1;
      });
      app.server.listen(port, host, () => {
        const address = app.server.address();
        const urlHost = host.includes(':') ? `[${host}]` : host;
        console.log(`MUSE listening at http://${urlHost}:${address.port}`);
      });

      let shuttingDown = false;
      const shutdown = async (signal) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`Received ${signal}; closing MUSE gracefully.`);
        const force = setTimeout(() => process.exit(1), 10_000);
        force.unref();
        try {
          await app.close();
          clearTimeout(force);
          process.exitCode = 0;
        } catch (error) {
          console.error(`MUSE shutdown failed: ${error.message}`);
          process.exitCode = 1;
        }
      };
      process.once('SIGINT', () => void shutdown('SIGINT'));
      process.once('SIGTERM', () => void shutdown('SIGTERM'));
    }
  }
}
