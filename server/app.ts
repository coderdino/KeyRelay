import express from 'express';
import type { ErrorRequestHandler, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { parseEnv } from 'node:util';
import { DAY, COOKIE, LIMITS, SHARE_TTLS } from './constants.js';
import { digest, token, type Vault } from './vault.js';

type Account = { id: number; email: string; password_hash: string };
type Secret = { id: number; name: string; encrypted: string; note: string; updated_at: number };
const sessionDays = 7;
const shareErrors = {
  expired: 'Ask the sender to create a fresh link.',
  viewed: 'A one-time link can’t show the secret again. Ask the sender for a new link if you still need it.',
  revoked: 'This link was disabled. Ask the sender for a new link if you still need it.',
} as const;

class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

function body(req: Request): Record<string, unknown> {
  if (!req.is('application/json') || !req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    throw new HttpError(400, 'Send a JSON object.');
  }
  return req.body;
}

function credentials(req: Request) {
  const { email, password } = body(req);
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof password !== 'string' || password.length < 10 || Buffer.byteLength(password) > 72) {
    throw new HttpError(400, 'Enter a valid email and a password with at least 10 characters and at most 72 bytes.');
  }
  return { email: email.trim().toLowerCase(), password };
}

function secretInput(req: Request) {
  const { name, value, note = '' } = body(req);
  if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)) {
    throw new HttpError(400, 'Use 1–64 letters, digits, or underscores for the name, starting with a letter or underscore.');
  }
  if (typeof value !== 'string' || !value.length || value.length > 16_384 || typeof note !== 'string' || note.length > 300) {
    throw new HttpError(400, 'Enter a value of up to 16,384 characters and an optional note of up to 300 characters.');
  }
  return { name, value, note };
}

export function createApp(vault: Vault, opts: { now?: () => number; secureCookies?: boolean; trustProxy?: number; dev?: boolean } = {}) {
  const app = express();
  const { db, seal, open, log } = vault;
  const now = opts.now ?? Date.now;
  const cookieOptions = { httpOnly: true, secure: opts.secureCookies ?? false, sameSite: 'strict' as const, path: '/' };
  app.disable('x-powered-by');
  if (opts.trustProxy) app.set('trust proxy', opts.trustProxy);
  app.use(helmet({
    referrerPolicy: { policy: 'no-referrer' },
    contentSecurityPolicy: opts.dev ? false : { directives: { 'upgrade-insecure-requests': opts.secureCookies ? [] : null } },
    strictTransportSecurity: opts.secureCookies ? undefined : false,
  }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', express.json({ limit: '112kb' }), cookieParser());

  const accountLookup = db.prepare('SELECT id, email FROM accounts WHERE id = (SELECT owner FROM sessions WHERE hash = ? AND expires_at > ?)');
  const sessionAccount = (req: Request) => {
    const session = req.cookies[COOKIE];
    const user = typeof session === 'string' && accountLookup.get(digest(session), now()) as Pick<Account, 'id' | 'email'> | undefined;
    if (!user) throw new HttpError(401, 'Sign in to continue.');
    return user;
  };
  const masterAccount = (req: Request) => {
    const match = /^Bearer (kr_live_[A-Za-z0-9_-]{43})$/i.exec(req.get('Authorization') ?? '');
    const user = match && db.prepare('SELECT id FROM accounts WHERE master_hash = ?').get(digest(match[1])) as Pick<Account, 'id'> | undefined;
    if (!user) throw new HttpError(401, 'A valid Bearer master key is required.');
    return user.id;
  };
  const issueSession = (req: Request, res: Response, owner: number) => {
    const session = token('krs_');
    const previous = req.cookies[COOKIE];
    db.transaction(() => {
      if (typeof previous === 'string') db.prepare('DELETE FROM sessions WHERE hash = ?').run(digest(previous));
      db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(session), owner, now() + sessionDays * DAY);
    })();
    res.cookie(COOKIE, session, { ...cookieOptions, maxAge: sessionDays * DAY });
  };
  const authLimiter = rateLimit({
    windowMs: 15 * 60_000, limit: 40, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' },
  });
  const apiLimiter = rateLimit({
    windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many API requests. Try again in a minute.' },
  });
  const shareLimiter = rateLimit({
    windowMs: 15 * 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many share requests. Try again in 15 minutes.' },
  });
  app.use('/api/v1', apiLimiter);
  app.use('/api/public/shares', shareLimiter);
  const dummyHash = bcrypt.hashSync('not-an-account', 12);
  app.post('/api/auth/signup', authLimiter, async (req, res) => {
    const { email, password } = credentials(req);
    const passwordHash = await bcrypt.hash(password, 12);
    const masterKey = token('kr_live_');
    const result = db.prepare('INSERT OR IGNORE INTO accounts (email, password_hash, master_hash) VALUES (?, ?, ?)')
      .run(email, passwordHash, digest(masterKey));
    if (!result.changes) throw new HttpError(409, 'An account already uses that email.');
    issueSession(req, res, Number(result.lastInsertRowid));
    res.status(201).json({ email, masterKey });
  });
  app.post('/api/auth/login', authLimiter, async (req, res) => {
    const { email, password } = credentials(req);
    const user = db.prepare('SELECT id, email, password_hash FROM accounts WHERE email = ?').get(email) as Account | undefined;
    if (!(await bcrypt.compare(password, user?.password_hash ?? dummyHash)) || !user) {
      throw new HttpError(401, 'Email or password is incorrect.');
    }
    issueSession(req, res, user.id);
    res.json({ email: user.email });
  });
  app.post('/api/auth/logout', (req, res) => {
    body(req);
    const previous = req.cookies[COOKIE];
    if (typeof previous === 'string') db.prepare('DELETE FROM sessions WHERE hash = ?').run(digest(previous));
    res.clearCookie(COOKIE, cookieOptions).sendStatus(204);
  });
  app.get('/api/auth/session', (req, res) => res.json({ email: sessionAccount(req).email }));
  app.post('/api/vault/master-key/rotate', (req, res) => {
    body(req);
    const user = sessionAccount(req);
    const masterKey = token('kr_live_');
    db.transaction(() => {
      db.prepare('UPDATE accounts SET master_hash = ? WHERE id = ?').run(digest(masterKey), user.id);
      log(user.id, 'Master key rotated', 'Master key', now());
    }).immediate();
    res.json({ masterKey });
  });

  const findSecret = (owner: number, name: string) => {
    const item = db.prepare('SELECT * FROM secrets WHERE owner = ? AND name = ?').get(owner, name) as Secret | undefined;
    if (!item) throw new HttpError(404, 'Secret not found.');
    return item;
  };
  const usage = (owner: number) => {
    const current = new Date(now());
    const month = current.toISOString().slice(0, 7);
    const sharesResetAt = Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 1);
    const secrets = (db.prepare('SELECT count(*) AS count FROM secrets WHERE owner = ?').get(owner) as { count: number }).count;
    const shares = (db.prepare('SELECT count FROM share_usage WHERE owner = ? AND month = ?').get(owner, month) as { count: number } | undefined)?.count ?? 0;
    return { month, secrets, shares, vaults: 1, sharesResetAt };
  };
  app.get('/api/vault/overview', (req, res) => {
    const owner = sessionAccount(req).id;
    const secrets = db.prepare('SELECT name, note, updated_at AS updatedAt FROM secrets WHERE owner = ? ORDER BY name').all(owner);
    const shares = db.prepare(`
      SELECT shares.id, name, expires_at AS expiresAt FROM shares JOIN secrets ON secrets.id = shares.secret_id
      WHERE owner = ? AND expires_at > ? ORDER BY shares.created_at DESC
    `).all(owner, now());
    const logs = db.prepare(`
      SELECT action, subject, occurred_at AS occurredAt FROM access_log
      WHERE owner = ? AND occurred_at >= ? ORDER BY occurred_at DESC, id DESC LIMIT ?
    `).all(owner, now() - LIMITS.historyDays * DAY, LIMITS.historyEntries);
    res.json({ secrets, shares, logs, usage: usage(owner), limits: LIMITS });
  });
  app.post('/api/vault/secrets', (req, res) => {
    const owner = sessionAccount(req).id;
    const { name, value, note } = secretInput(req);
    db.transaction(() => {
      if (usage(owner).secrets >= LIMITS.secrets) {
        throw new HttpError(409, `The Free vault holds up to ${LIMITS.secrets} secrets. Delete one before adding another.`);
      }
      if (!db.prepare('INSERT OR IGNORE INTO secrets(owner, name, encrypted, note, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(owner, name, seal(value, owner, name), note, now()).changes) {
        throw new HttpError(409, 'A secret with this name already exists.');
      }
    }).immediate();
    res.status(201).json({ name });
  });
  app.get('/api/vault/secrets/:name', (req, res) => {
    const owner = sessionAccount(req).id;
    const item = findSecret(owner, req.params.name);
    const value = open(item.encrypted, owner, item.name);
    log(owner, 'Vault reveal', item.name, now());
    res.json({ name: item.name, value, note: item.note });
  });
  const revokeSecretShares = (secretId: number, timestamp: number) => {
    db.prepare(`
      INSERT INTO share_outcomes (hash, reason, closed_at)
      SELECT hash, CASE WHEN expires_at <= ? THEN 'expired' ELSE 'revoked' END, min(expires_at, ?)
      FROM shares WHERE secret_id = ?
    `).run(timestamp, timestamp, secretId);
    db.prepare('DELETE FROM shares WHERE secret_id = ?').run(secretId);
  };
  app.put('/api/vault/secrets/:name', (req, res) => {
    const owner = sessionAccount(req).id;
    const { name, value, note } = secretInput(req);
    db.transaction(() => {
      const item = findSecret(owner, req.params.name);
      if (!db.prepare('UPDATE OR IGNORE secrets SET name = ?, encrypted = ?, note = ?, updated_at = ? WHERE id = ?')
        .run(name, seal(value, owner, name), note, now(), item.id).changes) {
        throw new HttpError(409, 'A secret with this name already exists.');
      }
      if (name !== item.name || value !== open(item.encrypted, owner, item.name)) {
        revokeSecretShares(item.id, now());
      }
    }).immediate();
    res.json({ name });
  });
  app.delete('/api/vault/secrets/:name', (req, res) => {
    const owner = sessionAccount(req).id;
    db.transaction(() => {
      const item = findSecret(owner, req.params.name);
      revokeSecretShares(item.id, now());
      db.prepare('DELETE FROM secrets WHERE id = ?').run(item.id);
    }).immediate();
    res.sendStatus(204);
  });
  app.post('/api/vault/shares', (req, res) => {
    const owner = sessionAccount(req).id;
    const { name, ttl } = body(req);
    if (typeof name !== 'string' || typeof ttl !== 'string' || !Object.hasOwn(SHARE_TTLS, ttl)) {
      throw new HttpError(400, 'Choose a secret and a supported expiry.');
    }
    const shareToken = token('krl_');
    const expiresAt = now() + SHARE_TTLS[ttl as keyof typeof SHARE_TTLS];
    db.transaction(() => {
      const item = findSecret(owner, name);
      const count = usage(owner);
      if (count.shares >= LIMITS.shares) {
        const date = new Date(count.sharesResetAt).toISOString().slice(0, 10);
        throw new HttpError(409, `Free includes ${LIMITS.shares} share links per UTC calendar month. Your quota resets on ${date} at 00:00 UTC.`);
      }
      const timestamp = now();
      db.prepare('INSERT INTO shares (hash, secret_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
        .run(digest(shareToken), item.id, expiresAt, timestamp);
      db.prepare(`
        INSERT INTO share_usage VALUES (?, ?, 1) ON CONFLICT(owner, month) DO UPDATE SET count = count + 1
      `).run(owner, count.month);
      log(owner, 'Share created', item.name, timestamp);
    }).immediate();
    res.status(201).json({ path: '/s/' + shareToken, expiresAt });
  });
  app.delete('/api/vault/shares/:id', (req, res) => {
    const owner = sessionAccount(req).id;
    db.transaction(() => {
      const timestamp = now();
      const entry = db.prepare(`
        SELECT shares.hash, secrets.name FROM shares JOIN secrets ON shares.secret_id = secrets.id
        WHERE shares.id = ? AND owner = ? AND expires_at > ?
      `).get(req.params.id, owner, timestamp) as { hash: string; name: string } | undefined;
      if (!entry) throw new HttpError(404, 'Share not found.');
      db.prepare("INSERT INTO share_outcomes (hash, reason, closed_at) VALUES (?, 'revoked', ?)").run(entry.hash, timestamp);
      db.prepare('DELETE FROM shares WHERE id = ?').run(req.params.id);
      log(owner, 'Share revoked', entry.name, timestamp);
    }).immediate();
    res.sendStatus(204);
  });
  const unavailableShare = (hash: string, timestamp: number) => {
    const oldest = timestamp - LIMITS.historyDays * DAY;
    const outcome = db.prepare(`
      SELECT 'expired' AS reason FROM shares WHERE hash = ? AND expires_at > ? AND expires_at <= ?
      UNION ALL
      SELECT reason FROM share_outcomes WHERE hash = ? AND closed_at > ?
    `).get(hash, oldest, timestamp, hash, oldest) as { reason: keyof typeof shareErrors } | undefined;
    return outcome ? new HttpError(410, shareErrors[outcome.reason], outcome.reason) :
      new HttpError(404, 'Check the full link or ask the sender for a new one.', 'not_found');
  };
  app.get('/api/public/shares/:token', (req, res) => {
    const hash = digest(req.params.token);
    const timestamp = now();
    const active = db.prepare('SELECT 1 FROM shares WHERE hash = ? AND expires_at > ?')
      .get(hash, timestamp);
    if (!active) throw unavailableShare(hash, timestamp);
    res.sendStatus(204);
  });
  app.post('/api/public/shares/:token/reveal', (req, res) => {
    body(req);
    const hash = digest(req.params.token);
    const reveal = db.transaction(() => {
      const timestamp = now();
      const entry = db.prepare(`
        SELECT shares.id, owner, name, encrypted FROM shares JOIN secrets ON secrets.id = shares.secret_id
        WHERE hash = ? AND expires_at > ?
      `).get(hash, timestamp) as { id: number; owner: number; name: string; encrypted: string } | undefined;
      if (!entry) throw unavailableShare(hash, timestamp);
      const value = open(entry.encrypted, entry.owner, entry.name);
      db.prepare("INSERT INTO share_outcomes (hash, reason, closed_at) VALUES (?, 'viewed', ?)").run(hash, timestamp);
      db.prepare('DELETE FROM shares WHERE id = ?').run(entry.id);
      log(entry.owner, 'Share viewed', entry.name, timestamp);
      return { name: entry.name, value };
    }).immediate();
    res.json(reveal);
  });

  const allSecrets = (owner: number) => {
    const items = db.prepare('SELECT * FROM secrets WHERE owner = ? ORDER BY name').all(owner) as Secret[];
    return items.map(item => ({ name: item.name, value: open(item.encrypted, owner, item.name) }));
  };
  app.get('/api/v1/secrets', (req, res) => {
    const owner = masterAccount(req);
    const secrets = allSecrets(owner);
    log(owner, 'API fetch', 'All secrets', now());
    res.json({ secrets });
  });
  app.get('/api/v1/export.env', (req, res) => {
    const owner = masterAccount(req);
    const lines = allSecrets(owner).map(({ name, value }) => {
      const quote = ['"', "'", String.fromCharCode(96)].find(delimiter => {
        if (value.includes(delimiter) || (delimiter === '"' && /\\[nr]/.test(value))) return false;
        return parseEnv('VALUE=' + delimiter + value + delimiter).VALUE === value;
      });
      if (!quote || value.includes('\r') || value.includes('\0')) {
        throw new HttpError(422, 'Cannot safely export ' + name + ' as dotenv. Fetch the original value with GET /api/v1/secrets/' + name + ' instead.');
      }
      return name + '=' + quote + value + quote;
    });
    log(owner, 'API export', '.env export', now());
    res.type('text/plain').send(lines.length ? lines.join('\n') + '\n' : '');
  });
  app.get('/api/v1/secrets/:name', (req, res) => {
    const owner = masterAccount(req);
    const item = findSecret(owner, req.params.name);
    const value = open(item.encrypted, owner, item.name);
    log(owner, 'API fetch', item.name, now());
    res.json({ name: item.name, value });
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  const onError: ErrorRequestHandler = (error, req, res, next) => {
    if (res.headersSent) { next(error); return; }
    if (error instanceof HttpError) {
      if (error.status === 401 && req.path.startsWith('/api/v1/')) res.set('WWW-Authenticate', 'Bearer');
      res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
      return;
    }
    const status = error?.status;
    if (status === 400 || status === 413) {
      res.status(status).json({ error: status === 400 ? 'Invalid request.' : 'Request is too large.' });
      return;
    }
    console.error('KeyRelay could not process a request.');
    res.status(500).json({ error: 'Something went wrong. Try again.' });
  };
  app.use(onError);
  return app;
}
