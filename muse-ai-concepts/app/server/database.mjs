import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export const nowIso = () => new Date().toISOString();

const SCHEMA = `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    preferences TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user_idx ON sessions(user_id);
  CREATE INDEX sessions_expiry_idx ON sessions(expires_at);

  CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    prompt TEXT NOT NULL,
    style TEXT NOT NULL DEFAULT '',
    favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(id, user_id)
  );
  CREATE INDEX projects_user_updated_idx ON projects(user_id, updated_at DESC, id DESC);

  CREATE TABLE generation_tasks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL,
    provider_id TEXT REFERENCES providers(id) ON DELETE SET NULL,
    prompt TEXT NOT NULL,
    style TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'blocked')),
    error_code TEXT,
    error_message TEXT,
    idempotency_key TEXT,
    attempt INTEGER NOT NULL DEFAULT 1 CHECK (attempt >= 1),
    retry_of TEXT REFERENCES generation_tasks(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id, user_id) REFERENCES projects(id, user_id) ON DELETE CASCADE
  );
  CREATE UNIQUE INDEX generation_tasks_idempotency_idx
    ON generation_tasks(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
  CREATE INDEX generation_tasks_user_created_idx ON generation_tasks(user_id, created_at DESC, id DESC);
  CREATE INDEX generation_tasks_project_idx ON generation_tasks(project_id, created_at DESC, id DESC);

  CREATE TABLE providers (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('openai', 'azure-openai', 'stability', 'replicate', 'custom')),
    base_url TEXT NOT NULL,
    model TEXT NOT NULL,
    api_key_ciphertext TEXT,
    is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX providers_one_active_idx ON providers(user_id) WHERE is_active = 1;
  CREATE INDEX providers_user_created_idx ON providers(user_id, created_at DESC, id DESC);

  CREATE TABLE assets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL,
    task_id TEXT REFERENCES generation_tasks(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'image',
    url TEXT NOT NULL,
    storage_path TEXT,
    mime_type TEXT,
    byte_size INTEGER,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id, user_id) REFERENCES projects(id, user_id) ON DELETE CASCADE
  );
  CREATE INDEX assets_project_idx ON assets(project_id, created_at DESC, id DESC);

  CREATE TABLE credit_entries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id TEXT REFERENCES generation_tasks(id) ON DELETE SET NULL,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    amount INTEGER NOT NULL CHECK (amount <> 0),
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX credit_entries_user_created_idx ON credit_entries(user_id, created_at DESC, id DESC);

  CREATE TABLE password_resets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    consumed_at TEXT
  );
  CREATE INDEX password_resets_user_idx ON password_resets(user_id);
  CREATE INDEX password_resets_expiry_idx ON password_resets(expires_at);
`;

export function openDatabase(dbPath) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
  const migrated = db.prepare('SELECT version FROM schema_migrations WHERE version = 1').get();
  if (!migrated) {
    transaction(db, () => {
      db.exec(SCHEMA);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?)').run(nowIso());
    });
  }
  const providerMigration = db.prepare('SELECT version FROM schema_migrations WHERE version = 2').get();
  if (!providerMigration) {
    transaction(db, () => {
      const columns = db.prepare('PRAGMA table_info(generation_tasks)').all();
      if (!columns.some((column) => column.name === 'provider_id')) {
        db.exec('ALTER TABLE generation_tasks ADD COLUMN provider_id TEXT REFERENCES providers(id) ON DELETE SET NULL;');
      }
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (2, ?)').run(nowIso());
    });
  }
  const assetMigration = db.prepare('SELECT version FROM schema_migrations WHERE version = 3').get();
  if (!assetMigration) {
    transaction(db, () => {
      const taskColumns = db.prepare('PRAGMA table_info(generation_tasks)').all();
      if (!taskColumns.some((column) => column.name === 'error_message')) {
        db.exec('ALTER TABLE generation_tasks ADD COLUMN error_message TEXT;');
      }
      const assetColumns = db.prepare('PRAGMA table_info(assets)').all();
      if (!assetColumns.some((column) => column.name === 'storage_path')) {
        db.exec('ALTER TABLE assets ADD COLUMN storage_path TEXT;');
      }
      if (!assetColumns.some((column) => column.name === 'mime_type')) {
        db.exec('ALTER TABLE assets ADD COLUMN mime_type TEXT;');
      }
      if (!assetColumns.some((column) => column.name === 'byte_size')) {
        db.exec('ALTER TABLE assets ADD COLUMN byte_size INTEGER;');
      }
      db.exec("UPDATE assets SET url = '/api/assets/' || id || '/content';");
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (3, ?)').run(nowIso());
    });
  }
  return db;
}

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Preserve the original error.
    }
    throw error;
  }
}

export function addCreditEntry(db, {
  userId,
  amount,
  taskId = null,
  projectId = null,
  reason = '',
  preventNegativeBalance = false,
}) {
  if (typeof userId !== 'string' || !userId) throw new TypeError('userId is required.');
  if (!Number.isSafeInteger(amount) || amount === 0) throw new TypeError('amount must be a non-zero integer.');
  return transaction(db, () => {
    if (preventNegativeBalance && amount < 0) {
      const balance = db.prepare('SELECT COALESCE(SUM(amount), 0) AS balance FROM credit_entries WHERE user_id = ?').get(userId).balance;
      if (balance + amount < 0) {
        const error = new Error('Insufficient credits.');
        error.code = 'INSUFFICIENT_CREDITS';
        throw error;
      }
    }
    const entry = {
      id: randomUUID(),
      user_id: userId,
      task_id: taskId,
      project_id: projectId,
      amount,
      reason: String(reason || ''),
      created_at: nowIso(),
    };
    db.prepare(`
      INSERT INTO credit_entries (id, user_id, task_id, project_id, amount, reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(entry.id, entry.user_id, entry.task_id, entry.project_id, entry.amount, entry.reason, entry.created_at);
    return creditFromRow(entry);
  });
}

export function userFromRow(row) {
  if (!row) return null;
  let preferences = {};
  try {
    const parsed = JSON.parse(row.preferences);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) preferences = parsed;
  } catch {
    // A malformed local preference value should not expose internals or block login.
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    preferences,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function projectFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    prompt: row.prompt,
    style: row.style,
    favorite: Boolean(row.favorite),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    taskCount: Number(row.task_count || 0),
    assetCount: Number(row.asset_count || 0),
  };
}

export function taskFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    projectId: row.project_id,
    providerId: row.provider_id || null,
    prompt: row.prompt,
    style: row.style,
    status: row.status,
    errorCode: row.error_code || null,
    errorMessage: row.error_message || null,
    attempt: Number(row.attempt),
    retryOf: row.retry_of,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function providerFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    baseUrl: row.base_url,
    model: row.model,
    isActive: Boolean(row.is_active),
    hasApiKey: Boolean(row.api_key_ciphertext),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function creditFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    taskId: row.task_id,
    projectId: row.project_id,
    amount: Number(row.amount),
    reason: row.reason,
    createdAt: row.created_at,
  };
}

export function assetFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    projectId: row.project_id,
    taskId: row.task_id,
    kind: row.kind,
    url: `/api/assets/${row.id}/content`,
    mimeType: row.mime_type || null,
    byteSize: row.byte_size === null || row.byte_size === undefined ? null : Number(row.byte_size),
    createdAt: row.created_at,
  };
}
