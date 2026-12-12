import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  nowIso,
  transaction,
  userFromRow,
} from './database.mjs';
import {
  REMEMBER_SECONDS,
  SESSION_COOKIE,
  SESSION_SECONDS,
  HttpError,
  clearSessionCookie,
  parseCookies,
  readJson,
  requestOrigin,
  sendJson,
  sessionCookie,
} from './http.mjs';
import {
  hashPassword,
  hashToken,
  isValidPassword,
  normalizeEmail,
  randomToken,
  verifyPassword,
} from './security.mjs';

const FORGOT_RESPONSE = Object.freeze({
  ok: true,
  message: 'If an account exists, password reset instructions have been created.',
});
const DEFAULT_PREFERENCES = Object.freeze({ defaultStyle: '', notify: true, reducedMotion: false });
const PREFERENCE_KEYS = new Set(['defaultStyle', 'notify', 'reducedMotion']);

function validation(message) {
  return new HttpError(400, 'VALIDATION_ERROR', message);
}

function validateRemember(value) {
  if (value !== undefined && typeof value !== 'boolean') throw validation('remember must be a boolean.');
  return value === true;
}

function validatePassword(password, field = 'password') {
  if (!isValidPassword(password)) throw validation(`${field} must be a string of 10 to 200 characters.`);
  return password;
}

function validateName(name, email) {
  if (name !== undefined && typeof name !== 'string') throw validation('name must be a string.');
  const trimmed = name === undefined ? '' : name.trim();
  if (trimmed.length > 80) throw validation('name must be at most 80 characters.');
  return trimmed || email.split('@')[0].slice(0, 80);
}

function issueSession(db, userId, remember) {
  const token = randomToken(32);
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date(now).toISOString());
  db.prepare('INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(
    randomUUID(),
    userId,
    hashToken(token),
    new Date(now).toISOString(),
    new Date(now + (remember ? REMEMBER_SECONDS : SESSION_SECONDS) * 1000).toISOString(),
  );
  return token;
}

export function authenticate(req, db, required = true) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) {
    if (required) throw new HttpError(401, 'AUTH_REQUIRED', 'Authentication is required.');
    return null;
  }
  const row = db.prepare(`
    SELECT u.*, s.id AS session_id, s.expires_at AS session_expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).get(hashToken(token), nowIso());
  if (!row) {
    if (required) throw new HttpError(401, 'AUTH_REQUIRED', 'Authentication is required.');
    return null;
  }
  return { user: userFromRow(row), session: { id: row.session_id, expiresAt: row.session_expires_at } };
}

export async function register(req, res, ctx) {
  const body = await readJson(req);
  const email = normalizeEmail(body.email);
  if (!email) throw validation('Enter a valid email address.');
  const password = validatePassword(body.password);
  const name = validateName(body.name, email);
  const remember = validateRemember(body.remember);
  if (ctx.db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
    throw new HttpError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
  }
  const passwordHash = await hashPassword(password);
  const now = nowIso();
  const user = {
    id: randomUUID(),
    email,
    name,
    password_hash: passwordHash,
    preferences: JSON.stringify(DEFAULT_PREFERENCES),
    created_at: now,
    updated_at: now,
  };
  try {
    ctx.db.prepare(`
      INSERT INTO users (id, email, name, password_hash, preferences, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(user.id, user.email, user.name, user.password_hash, user.preferences, now, now);
  } catch (error) {
    if (/UNIQUE constraint failed: users\.email/.test(error.message)) {
      throw new HttpError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }
    throw error;
  }
  const token = issueSession(ctx.db, user.id, remember);
  sendJson(res, 201, { user: userFromRow(user) }, { 'Set-Cookie': sessionCookie(req, token, remember) });
}

export async function login(req, res, ctx) {
  const body = await readJson(req);
  const remember = validateRemember(body.remember);
  const email = normalizeEmail(body.email);
  const password = isValidPassword(body.password) ? body.password : 'invalid-login-password';
  const row = email ? ctx.db.prepare('SELECT * FROM users WHERE email = ?').get(email) : null;
  const valid = row
    ? await verifyPassword(password, row.password_hash)
    : (await hashPassword(password), false);
  if (!row || !valid) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  const token = issueSession(ctx.db, row.id, remember);
  sendJson(res, 200, { user: userFromRow(row) }, { 'Set-Cookie': sessionCookie(req, token, remember) });
}

export function logout(req, res, ctx) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) ctx.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie(req) });
}

export function me(req, res, ctx) {
  const auth = authenticate(req, ctx.db);
  sendJson(res, 200, { user: auth.user });
}

export async function forgot(req, res, ctx) {
  const body = await readJson(req);
  const email = normalizeEmail(body.email);
  const user = email ? ctx.db.prepare('SELECT id, email FROM users WHERE email = ?').get(email) : null;
  if (user) {
    const token = randomToken(32);
    const id = randomUUID();
    const createdAt = nowIso();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    ctx.db.prepare('DELETE FROM password_resets WHERE expires_at <= ?').run(createdAt);
    ctx.db.prepare(`
      INSERT INTO password_resets (id, user_id, token_hash, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, user.id, hashToken(token), createdAt, expiresAt);
    const origin = String(ctx.appOrigin || requestOrigin(req)).replace(/\/+$/, '');
    const mail = {
      id,
      to: user.email,
      subject: 'Reset your MUSE password',
      createdAt,
      resetUrl: `${origin}/?reset=${encodeURIComponent(token)}#login`,
    };
    try {
      await mkdir(ctx.outboxDir, { recursive: true });
      await writeFile(join(ctx.outboxDir, `${id}.json`), `${JSON.stringify(mail, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
    } catch {
      // Keep the response indistinguishable; local mail delivery can be inspected on disk.
    }
  }
  sendJson(res, 202, FORGOT_RESPONSE);
}

export async function resetPassword(req, res, ctx) {
  const body = await readJson(req);
  const password = validatePassword(body.password);
  if (typeof body.token !== 'string' || body.token.length < 20 || body.token.length > 512) {
    throw new HttpError(400, 'INVALID_RESET_TOKEN', 'The reset token is invalid or expired.');
  }
  const tokenHash = hashToken(body.token);
  const reset = ctx.db.prepare(`
    SELECT * FROM password_resets
    WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?
  `).get(tokenHash, nowIso());
  if (!reset) throw new HttpError(400, 'INVALID_RESET_TOKEN', 'The reset token is invalid or expired.');
  const passwordHash = await hashPassword(password);
  const now = nowIso();
  const consumed = transaction(ctx.db, () => {
    const result = ctx.db.prepare(`
      UPDATE password_resets SET consumed_at = ?
      WHERE id = ? AND consumed_at IS NULL AND expires_at > ?
    `).run(now, reset.id, now);
    if (!result.changes) return false;
    ctx.db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(passwordHash, now, reset.user_id);
    ctx.db.prepare('UPDATE password_resets SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL').run(now, reset.user_id);
    ctx.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(reset.user_id);
    return true;
  });
  if (!consumed) throw new HttpError(400, 'INVALID_RESET_TOKEN', 'The reset token is invalid or expired.');
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie(req) });
}

export async function updatePreferences(req, res, ctx) {
  const auth = authenticate(req, ctx.db);
  const body = await readJson(req);
  const keys = Object.keys(body);
  if (!keys.length || keys.some((key) => !PREFERENCE_KEYS.has(key))) {
    throw validation('Only defaultStyle, notify and reducedMotion preferences are allowed.');
  }
  const next = { ...DEFAULT_PREFERENCES, ...auth.user.preferences };
  if (Object.hasOwn(body, 'defaultStyle')) {
    if (typeof body.defaultStyle !== 'string' || body.defaultStyle.trim().length > 60) {
      throw validation('defaultStyle must be a string of at most 60 characters.');
    }
    next.defaultStyle = body.defaultStyle.trim();
  }
  if (Object.hasOwn(body, 'notify')) {
    if (typeof body.notify !== 'boolean') throw validation('notify must be a boolean.');
    next.notify = body.notify;
  }
  if (Object.hasOwn(body, 'reducedMotion')) {
    if (typeof body.reducedMotion !== 'boolean') throw validation('reducedMotion must be a boolean.');
    next.reducedMotion = body.reducedMotion;
  }
  const now = nowIso();
  ctx.db.prepare('UPDATE users SET preferences = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(next), now, auth.user.id);
  const user = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(auth.user.id);
  sendJson(res, 200, { user: userFromRow(user) });
}

export async function changePassword(req, res, ctx) {
  const auth = authenticate(req, ctx.db);
  const body = await readJson(req);
  const newPassword = validatePassword(body.newPassword, 'newPassword');
  if (typeof body.currentPassword !== 'string' || body.currentPassword.length > 200) {
    throw new HttpError(400, 'INVALID_CURRENT_PASSWORD', 'The current password is incorrect.');
  }
  const row = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(auth.user.id);
  if (!await verifyPassword(body.currentPassword, row.password_hash)) {
    throw new HttpError(400, 'INVALID_CURRENT_PASSWORD', 'The current password is incorrect.');
  }
  const passwordHash = await hashPassword(newPassword);
  const now = nowIso();
  transaction(ctx.db, () => {
    ctx.db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(passwordHash, now, auth.user.id);
    ctx.db.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').run(auth.user.id, auth.session.id);
  });
  sendJson(res, 200, { ok: true });
}

export async function deleteAccount(req, res, ctx) {
  const auth = authenticate(req, ctx.db);
  const body = await readJson(req);
  const email = normalizeEmail(body.email);
  const row = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(auth.user.id);
  const passwordMatches = typeof body.password === 'string'
    && body.password.length <= 200
    && await verifyPassword(body.password, row.password_hash);
  if (email !== row.email || !passwordMatches) {
    throw new HttpError(400, 'ACCOUNT_CONFIRMATION_FAILED', 'The email or password is incorrect.');
  }
  ctx.db.prepare('DELETE FROM users WHERE id = ?').run(auth.user.id);
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie(req) });
}
