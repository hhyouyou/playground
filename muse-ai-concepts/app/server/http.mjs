export const MAX_JSON_BYTES = 1024 * 1024;
export const SESSION_COOKIE = 'muse_session';
export const SESSION_SECONDS = 24 * 60 * 60;
export const REMEMBER_SECONDS = 30 * 24 * 60 * 60;

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export function setSecurityHeaders(res) {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "img-src 'self' data: https:",
    "script-src 'self'",
    "style-src 'self'",
    "connect-src 'self'",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
}

export function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

export function sendError(res, error) {
  if (res.headersSent) {
    if (!res.writableEnded) res.end();
    return;
  }
  const status = error instanceof HttpError ? error.status : 500;
  const code = error instanceof HttpError ? error.code : 'INTERNAL_ERROR';
  const message = error instanceof HttpError ? error.message : 'An unexpected server error occurred.';
  sendJson(res, status, { error: { code, message } });
}

export function assertMutation(req) {
  if (req.headers['x-muse-request'] !== '1') {
    throw new HttpError(403, 'CSRF_REJECTED', 'Send the X-MUSE-Request: 1 header for mutations.');
  }
  const origin = req.headers.origin;
  if (origin === undefined) return;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new HttpError(403, 'ORIGIN_REJECTED', 'The request Origin is invalid.');
  }
  const protocol = req.socket.encrypted ? 'https:' : 'http:';
  const host = String(req.headers.host || '').toLowerCase();
  if (
    parsed.protocol !== protocol
    || parsed.host.toLowerCase() !== host
    || parsed.pathname !== '/'
    || parsed.search
    || parsed.hash
    || parsed.username
    || parsed.password
  ) {
    throw new HttpError(403, 'ORIGIN_REJECTED', 'The request Origin does not match this server.');
  }
}

export async function readJson(req, { limit = MAX_JSON_BYTES } = {}) {
  const contentType = String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    req.resume();
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use Content-Type: application/json.');
  }

  const text = await new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
      } else if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(new HttpError(413, 'JSON_BODY_TOO_LARGE', 'The JSON body exceeds the 1 MB limit.'));
        return;
      }
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('aborted', () => reject(new HttpError(400, 'REQUEST_ABORTED', 'The request was aborted.')));
    req.on('error', () => reject(new HttpError(400, 'REQUEST_READ_FAILED', 'The request body could not be read.')));
  });

  if (!text.trim()) return {};
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'The request body is not valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'INVALID_JSON', 'The JSON body must be an object.');
  }
  return body;
}

export function parseCookies(req) {
  const result = Object.create(null);
  const header = req.headers.cookie;
  if (!header) return result;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (!name || Object.hasOwn(result, name)) continue;
    try {
      result[name] = decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      result[name] = '';
    }
  }
  return result;
}

export function sessionCookie(req, token, remember) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
  ];
  if (remember) parts.push(`Max-Age=${REMEMBER_SECONDS}`);
  if (req.socket.encrypted || process.env.MUSE_SECURE_COOKIES === '1') parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie(req) {
  const parts = [
    `${SESSION_COOKIE}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (req.socket.encrypted || process.env.MUSE_SECURE_COOKIES === '1') parts.push('Secure');
  return parts.join('; ');
}

export function requestOrigin(req) {
  const protocol = req.socket.encrypted ? 'https' : 'http';
  const host = req.headers.host || '127.0.0.1:4173';
  return `${protocol}://${host}`;
}

export function methodNotAllowed(res, allowed) {
  sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' } }, { Allow: allowed.join(', ') });
}
