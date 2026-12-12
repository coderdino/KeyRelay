import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { DAY, LIMITS } from './constants.js';
import { createVault } from './vault.js';

const vault = createVault(':memory:', randomBytes(32));
let time = Date.UTC(2026, 0, 1);
const app = createApp(vault, { now: () => time });
const password = 'test-only passphrase';
let accountNumber = 0;
async function signup() {
  const agent = request.agent(app);
  const email = 'builder-' + ++accountNumber + '@example.test';
  const response = await agent.post('/api/auth/signup').send({ email, password }).expect(201);
  return { agent, email, response, key: response.body.masterKey as string };
}
const secret = { name: 'STRIPE_KEY', value: 'fixture#123', note: 'Test project' };
const add = (agent: ReturnType<typeof request.agent>) => agent.post('/api/vault/secrets').send(secret).expect(201);
const bearer = (key: string) => 'Bearer ' + key;
const single = '/api/v1/secrets/' + secret.name;
const makeShare = (agent: ReturnType<typeof request.agent>) =>
  agent.post('/api/vault/shares').send({ name: secret.name, ttl: '10m' });
const status = (path: string) => request(app).get('/api/public/shares/' + path.split('/').at(-1));
const reveal = (path: string) => request(app).post('/api/public/shares/' + path.split('/').at(-1) + '/reveal').send({});
afterAll(() => vault.db.close());

describe('accounts and vault', () => {
  it('requires a cookie for the dashboard; never returns the master key on login; invalidates logout', async () => {
    await request(app).get('/api/vault/overview').expect(401);
    const { agent, email, key, response } = await signup();
    expect(key).toMatch(/^kr_live_/);
    expect(response.headers['set-cookie'][0]).toMatch(/HttpOnly; SameSite=Strict/);
    const row = vault.db.prepare('SELECT master_hash, password_hash FROM accounts WHERE email = ?').get(email);
    expect(JSON.stringify(row)).not.toContain(key);
    expect(JSON.stringify(row)).not.toContain(password);
    await agent.get('/api/auth/session').expect(200, { email });
    await agent.post('/api/auth/logout').type('form').send({}).expect(400);
    await agent.post('/api/auth/logout').send({}).expect(204);
    await agent.get('/api/auth/session').expect(401);
    await agent.post('/api/auth/login').send({ email, password: 'wrong password' }).expect(401);
    await agent.post('/api/auth/login').send({ email, password }).expect(200, { email });
    await agent.get('/api/auth/session').expect(200, { email });
  });

  it('encrypts values, isolates accounts, and allows editing and deleting', async () => {
    const { agent, key, email } = await signup();
    const other = await signup();
    await add(agent);
    expect(JSON.stringify(vault.db.prepare('SELECT s.encrypted FROM secrets s JOIN accounts a ON a.id = s.owner WHERE a.email = ?').get(email))).not.toContain(secret.value);
    const overview = await agent.get('/api/vault/overview').expect(200);
    expect(overview.body.secrets[0]).toMatchObject({ name: secret.name, note: secret.note });
    expect(JSON.stringify(overview.body)).not.toContain(secret.value);
    await other.agent.get('/api/vault/secrets/' + secret.name).expect(404);
    await request(app).get(single).set('Authorization', bearer(other.key)).expect(404);
    const named = '/api/vault/secrets/' + secret.name;
    await agent.get(named).expect(200, secret);
    await agent.put(named).send({ ...secret, name: 'NEW_KEY', value: 'updated' }).expect(200);
    await agent.get(named).expect(404);
    await request(app).get('/api/v1/secrets/NEW_KEY').set('Authorization', bearer(key)).expect(200, { name: 'NEW_KEY', value: 'updated' });
    await agent.delete('/api/vault/secrets/NEW_KEY').expect(204);
    await request(app).get('/api/v1/secrets/NEW_KEY').set('Authorization', bearer(key)).expect(404);
  });

  it('fetches one or all by bearer key, exports dotenv, logs fetches, and rotates the key', async () => {
    const { agent, key } = await signup();
    await add(agent);
    const multiline = ' first # line\nsecond line ';
    const literal = 'literal\\ntext';
    await agent.post('/api/vault/secrets').send({ name: 'MULTILINE', value: multiline }).expect(201);
    await agent.post('/api/vault/secrets').send({ name: 'LITERAL', value: literal }).expect(201);
    await request(app).get(single).expect(401).expect('WWW-Authenticate', 'Bearer');
    await request(app).get(single).set('Authorization', bearer('kr_live_' + 'A'.repeat(43)))
      .expect(401, { error: 'A valid Bearer master key is required.' })
      .expect('WWW-Authenticate', 'Bearer');
    await request(app).get('/api/v1/secrets/stripe_key').set('Authorization', bearer(key))
      .expect(404, { error: 'Secret not found.' });
    const value = { name: secret.name, value: secret.value };
    const one = await request(app).get(single).set('Authorization', bearer(key)).expect(200, value);
    expect(one.headers['cache-control']).toBe('no-store');
    const list = await request(app).get('/api/v1/secrets').set('Authorization', bearer(key)).expect(200);
    expect(list.body.secrets).toContainEqual(value);
    const exported = await request(app).get('/api/v1/export.env').set('Authorization', bearer(key)).expect(200);
    expect(parseEnv(exported.text)).toEqual({ STRIPE_KEY: secret.value, MULTILINE: multiline, LITERAL: literal });
    const { body } = await agent.get('/api/vault/overview').expect(200);
    expect(body.logs.map((entry: { action: string }) => entry.action)).toEqual(['API export', 'API fetch', 'API fetch']);
    await agent.post('/api/vault/master-key/rotate').type('form').send({}).expect(400);
    const rotated = await agent.post('/api/vault/master-key/rotate').send({}).expect(200);
    await request(app).get(single).set('Authorization', bearer(key)).expect(401);
    await request(app).get(single).set('Authorization', bearer(rotated.body.masterKey)).expect(200, value);
    await agent.get('/api/vault/secrets/' + secret.name).expect(200);
    const afterRotate = await agent.get('/api/vault/overview').expect(200);
    expect(afterRotate.body.logs.map((entry: { action: string; subject: string }) => [entry.action, entry.subject]).slice(0, 3)).toEqual([
      ['Vault reveal', secret.name],
      ['API fetch', secret.name],
      ['Master key rotated', 'Master key'],
    ]);
  });

  it('points to the lossless JSON endpoint when a value prevents a dotenv export', async () => {
    const { agent, key } = await signup();
    await add(agent);
    const value = `contains ' " and \``;
    await agent.post('/api/vault/secrets').send({ name: 'COMPLEX', value }).expect(201);
    await request(app).get('/api/v1/export.env').set('Authorization', bearer(key))
      .expect('Cache-Control', 'no-store')
      .expect(422, { error: 'Cannot safely export COMPLEX as dotenv. Fetch the original value with GET /api/v1/secrets/COMPLEX instead.' });
    await request(app).get('/api/v1/secrets/COMPLEX').set('Authorization', bearer(key))
      .expect(200, { name: 'COMPLEX', value });
  });
});

describe('one-time shares', () => {
  it('does not burn on GET; exactly one concurrent reveal succeeds and is logged', async () => {
    const { agent } = await signup();
    await add(agent);
    const { body } = await makeShare(agent).expect(201);
    expect(body.path).toMatch(/^\/s\/krl_/);
    await request(app).get('/api/public/shares/' + body.path.split('/').at(-1) + '/reveal').expect(404);
    const active = await status(body.path).expect(204);
    expect(active.text).toBe('');
    expect(active.headers['cache-control']).toBe('no-store');
    await status(body.path).expect(204);
    const results = await Promise.all([reveal(body.path), reveal(body.path)]);
    expect(results.map(result => result.status).sort()).toEqual([200, 410]);
    expect(results.find(result => result.status === 200)?.body).toEqual({ name: secret.name, value: secret.value });
    expect(results.find(result => result.status === 200)?.headers).toMatchObject({
      'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
    });
    const overview = await agent.get('/api/vault/overview').expect(200);
    expect(overview.body.shares).toEqual([]);
    expect(overview.body.logs).toMatchObject([
      { action: 'Share viewed', subject: secret.name },
      { action: 'Share created', subject: secret.name },
    ]);
    await status(body.path).expect(410).expect(({ body }) => expect(body.code).toBe('viewed'));
    await reveal(body.path).expect(410).expect(({ body }) => expect(body.code).toBe('viewed'));
  });

  it('refuses expired, revoked, and superseded shares without disclosing the value', async () => {
    const { agent } = await signup();
    const other = await signup();
    await add(agent);
    const expired = await makeShare(agent).expect(201);
    time = expired.body.expiresAt;
    await status(expired.body.path).expect(410).expect(({ body }) => expect(body.code).toBe('expired'));
    await reveal(expired.body.path).expect(410).expect(({ body }) => expect(body.code).toBe('expired'));
    vault.cleanup(time);
    await status(expired.body.path).expect(410).expect(({ body }) => expect(body.code).toBe('expired'));
    const active = await makeShare(agent).expect(201);
    const overview = await agent.get('/api/vault/overview').expect(200);
    expect(overview.body.shares).toHaveLength(1);
    const revoke = '/api/vault/shares/' + overview.body.shares[0].id;
    await other.agent.delete(revoke).expect(404);
    await agent.delete(revoke).expect(204);
    await status(active.body.path).expect(410).expect(({ body }) => expect(body.code).toBe('revoked'));
    await reveal(active.body.path).expect(410).expect(({ body }) => expect(body.code).toBe('revoked'));
    const afterRevoke = await agent.get('/api/vault/overview').expect(200);
    expect(afterRevoke.body.logs[0]).toMatchObject({ action: 'Share revoked', subject: secret.name });
    const superseded = await makeShare(agent).expect(201);
    await agent.put('/api/vault/secrets/' + secret.name).send({ ...secret, value: 'replacement test value' }).expect(200);
    await reveal(superseded.body.path).expect(410).expect(({ body }) => expect(body.code).toBe('revoked'));

    const deleted = await makeShare(agent).expect(201);
    await agent.delete('/api/vault/secrets/' + secret.name).expect(204);
    await status(deleted.body.path).expect(410).expect(({ body }) => {
      expect(body).toEqual({ code: 'revoked', error: expect.any(String) });
      expect(JSON.stringify(body)).not.toContain(secret.name);
      expect(JSON.stringify(body)).not.toContain(secret.value);
    });
    time += LIMITS.historyDays * DAY;
    vault.cleanup(time);
    const forgotten = await status(deleted.body.path).expect(404);
    const unknown = await status('/s/krl_' + '0'.repeat(43)).expect(404);
    expect(forgotten.body).toEqual(unknown.body);
    expect(unknown.body.code).toBe('not_found');
  });
});

describe('free plan limits', () => {
  it('only returns the 100 most recent access events, newest first even at the same timestamp', async () => {
    const { agent, email } = await signup();
    const { id } = vault.db.prepare('SELECT id FROM accounts WHERE email = ?').get(email) as { id: number };
    for (let i = 0; i <= 100; i++) vault.log(id, 'API fetch', 'KEY_' + i, time);
    const { body } = await agent.get('/api/vault/overview').expect(200);
    expect(body.limits.historyEntries).toBe(100);
    expect(body.logs.map((entry: { subject: string }) => entry.subject))
      .toEqual(Array.from({ length: 100 }, (_, i) => 'KEY_' + (100 - i)));
  });

  it('caps secrets and counts all created shares even after deleting; resets shares by UTC month and expires logs', async () => {
    const { agent, key, email } = await signup();
    await add(agent);
    for (let i = 1; i < LIMITS.secrets; i++) {
      await agent.post('/api/vault/secrets').send({ ...secret, name: 'KEY_' + i }).expect(201);
    }
    await agent.post('/api/vault/secrets').send({ ...secret, name: 'EXCESS' }).expect(409);
    const active = await makeShare(agent).expect(201);
    for (let i = 1; i < LIMITS.shares; i++) await makeShare(agent).expect(201);
    const capped = await makeShare(agent).expect(409);
    expect(capped.body.error).toContain('2026-02-01 at 00:00 UTC');
    const overview = await agent.get('/api/vault/overview').expect(200);
    expect(overview.body.usage).toMatchObject({ vaults: 1, secrets: LIMITS.secrets, shares: LIMITS.shares });
    expect(overview.body.usage.sharesResetAt).toBe(Date.UTC(2026, 1, 1));
    await request(app).get(single).set('Authorization', bearer(key)).expect(200);
    await agent.get('/api/vault/secrets/' + secret.name).expect(200);
    await status(active.body.path).expect(204);
    await reveal(active.body.path).expect(200);
    await reveal(active.body.path).expect(410);
    await agent.delete('/api/vault/secrets/' + secret.name).expect(204);
    await add(agent);
    await makeShare(agent).expect(409);
    await request(app).get(single).set('Authorization', bearer(key)).expect(200);
    const later = Date.UTC(2026, 1, 1);
    time = later - LIMITS.historyDays * DAY - 1;
    await request(app).get(single).set('Authorization', bearer(key)).expect(200);
    time = later;
    vault.cleanup(time);
    await agent.post('/api/auth/login').send({ email, password }).expect(200);
    const cleared = await agent.get('/api/vault/overview').expect(200);
    expect(cleared.body.logs).toEqual([]);
    await makeShare(agent).expect(201);
    const next = await agent.get('/api/vault/overview').expect(200);
    expect(next.body.usage.shares).toBe(1);
    expect(next.body.usage.sharesResetAt).toBe(Date.UTC(2026, 2, 1));
    expect(next.body.logs).toMatchObject([{ action: 'Share created', subject: secret.name }]);
  });
});

describe('security hardening', () => {
  it('rate-limits /api/v1 and /api/public/shares', async () => {
    const isolatedVault = createVault(':memory:', randomBytes(32));
    const isolatedApp = createApp(isolatedVault);
    try {
      for (let i = 0; i < 120; i++) {
        await request(isolatedApp).get('/api/v1/secrets').expect(401);
      }
      await request(isolatedApp).get('/api/v1/secrets').expect(429);

      for (let i = 0; i < 60; i++) {
        await request(isolatedApp).get('/api/public/shares/krl_' + 'A'.repeat(43)).expect(404);
      }
      await request(isolatedApp).get('/api/public/shares/krl_' + 'A'.repeat(43)).expect(429);
    } finally {
      isolatedVault.db.close();
    }
  });

  it('restricts on-disk SQLite vault file permissions to owner-only (0600)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'keyrelay-perm-'));
    const dbFile = join(dir, 'vault.sqlite');
    const diskVault = createVault(dbFile, randomBytes(32));
    try {
      expect(statSync(dbFile).mode & 0o777).toBe(0o600);
    } finally {
      diskVault.db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
