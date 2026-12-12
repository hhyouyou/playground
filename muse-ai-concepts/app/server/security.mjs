import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const SCRYPT = Object.freeze({ N: 16_384, r: 8, p: 1, keyLength: 64 });

export function hashToken(token) {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || /[\u0000-\u001f\u007f\s]/.test(email)) return null;
  const parts = email.split('@');
  if (parts.length !== 2) return null;
  const [local, domain] = parts;
  if (!local || local.length > 64 || domain.length < 3 || domain.length > 253) return null;
  if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(domain)) return null;
  return email;
}

export function isValidPassword(password) {
  return typeof password === 'string' && password.length >= 10 && password.length <= 200;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, SCRYPT.keyLength, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: 64 * 1024 * 1024,
  });
  return [
    'scrypt',
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString('base64url'),
    Buffer.from(derived).toString('base64url'),
  ].join('$');
}

export async function verifyPassword(password, encoded) {
  try {
    const [algorithm, n, r, p, saltText, hashText, ...extra] = String(encoded).split('$');
    if (algorithm !== 'scrypt' || extra.length || !saltText || !hashText) return false;
    const options = { N: Number(n), r: Number(r), p: Number(p) };
    if (options.N !== SCRYPT.N || options.r !== SCRYPT.r || options.p !== SCRYPT.p) return false;
    const expected = Buffer.from(hashText, 'base64url');
    if (expected.length !== SCRYPT.keyLength) return false;
    const actual = Buffer.from(await scryptAsync(password, Buffer.from(saltText, 'base64url'), expected.length, {
      ...options,
      maxmem: 64 * 1024 * 1024,
    }));
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function loadDataKey(dataDir, configuredKey = process.env.MUSE_DATA_KEY) {
  if (configuredKey) {
    const text = String(configuredKey).trim();
    const key = /^[a-f\d]{64}$/i.test(text) ? Buffer.from(text, 'hex') : Buffer.from(text, 'base64');
    if (key.length !== 32) throw new Error('MUSE_DATA_KEY must decode to exactly 32 bytes (base64 or hex).');
    return key;
  }

  mkdirSync(dataDir, { recursive: true });
  const keyPath = join(dataDir, '.data-key');
  try {
    const key = Buffer.from(readFileSync(keyPath, 'utf8').trim(), 'base64');
    if (key.length !== 32) throw new Error(`Invalid local data key in ${keyPath}.`);
    return key;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const key = randomBytes(32);
    try {
      writeFileSync(keyPath, `${key.toString('base64')}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      return key;
    } catch (writeError) {
      if (writeError.code !== 'EEXIST') throw writeError;
      const existing = Buffer.from(readFileSync(keyPath, 'utf8').trim(), 'base64');
      if (existing.length !== 32) throw new Error(`Invalid local data key in ${keyPath}.`);
      return existing;
    }
  }
}

export function encryptSecret(plaintext, dataKey) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', dataKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join('.');
}

// Kept internal for a future provider adapter; plaintext keys never leave the server.
export function decryptSecret(encoded, dataKey) {
  const [version, ivText, tagText, ciphertextText, ...extra] = String(encoded).split('.');
  if (version !== 'v1' || extra.length || !ivText || !tagText || !ciphertextText) {
    throw new Error('Invalid encrypted secret.');
  }
  const decipher = createDecipheriv('aes-256-gcm', dataKey, Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextText, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
