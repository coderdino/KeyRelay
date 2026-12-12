import Database from 'better-sqlite3';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync } from 'node:fs';
import { DAY, LIMITS } from './constants.js';

export const token = (prefix: string) => prefix + randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export function createVault(path: string, key: Buffer) {
  if (key.length !== 32) throw new Error('The encryption key must be 32 bytes.');
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('secure_delete = ON');
  if (path !== ':memory:') {
    for (const file of [path, path + '-wal', path + '-shm']) {
      if (existsSync(file)) chmodSync(file, 0o600);
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, master_hash TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS sessions (
      hash TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES accounts(id), expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS secrets (
      id INTEGER PRIMARY KEY, owner INTEGER NOT NULL REFERENCES accounts(id),
      name TEXT NOT NULL, encrypted TEXT NOT NULL, note TEXT NOT NULL, updated_at INTEGER NOT NULL,
      UNIQUE(owner, name)
    );
    CREATE TABLE IF NOT EXISTS shares (
      id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT NOT NULL UNIQUE,
      secret_id INTEGER NOT NULL REFERENCES secrets(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS share_outcomes (
      hash TEXT PRIMARY KEY, reason TEXT NOT NULL, closed_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS share_outcomes_age ON share_outcomes(closed_at);
    CREATE TABLE IF NOT EXISTS share_usage (
      owner INTEGER NOT NULL REFERENCES accounts(id), month TEXT NOT NULL, count INTEGER NOT NULL,
      PRIMARY KEY(owner, month)
    );
    CREATE TABLE IF NOT EXISTS access_log (
      id INTEGER PRIMARY KEY, owner INTEGER NOT NULL REFERENCES accounts(id),
      action TEXT NOT NULL, subject TEXT NOT NULL, occurred_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS access_log_age ON access_log(occurred_at);
    CREATE INDEX IF NOT EXISTS access_log_owner_recent ON access_log(owner, occurred_at DESC, id DESC);
  `);
  const seal = (value: string, owner: number, name: string) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(JSON.stringify([owner, name])));
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
  };
  const open = (value: string, owner: number, name: string) => {
    const bytes = Buffer.from(value, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(JSON.stringify([owner, name])));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
  };
  const log = (owner: number, action: string, subject: string, now: number) =>
    db.prepare('INSERT INTO access_log(owner, action, subject, occurred_at) VALUES (?, ?, ?, ?)')
      .run(owner, action, subject, now);
  const cleanup = db.transaction((now: number) => {
    db.prepare(`
      INSERT INTO share_outcomes (hash, reason, closed_at)
      SELECT hash, 'expired', expires_at FROM shares WHERE expires_at <= ?
    `).run(now);
    db.prepare('DELETE FROM shares WHERE expires_at <= ?').run(now);
    db.prepare('DELETE FROM share_outcomes WHERE closed_at <= ?').run(now - LIMITS.historyDays * DAY);
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    db.prepare('DELETE FROM access_log WHERE occurred_at < ?').run(now - LIMITS.historyDays * DAY);
  });
  return { db, seal, open, log, cleanup };
}

export type Vault = ReturnType<typeof createVault>;
