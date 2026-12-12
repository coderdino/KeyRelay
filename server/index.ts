import express from 'express';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createApp } from './app.js';
import { createVault } from './vault.js';

const dbPath = resolve(process.env.KEYRELAY_DB_PATH ?? 'data/keyrelay.sqlite');
const dev = process.argv[1]?.endsWith('.ts');
const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT ?? 3000);
const trustProxy = Number(process.env.KEYRELAY_TRUST_PROXY ?? 0);
const secureCookies = process.env.KEYRELAY_SECURE_COOKIES === 'true' || production;
mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
let keyHex = process.env.KEYRELAY_ENCRYPTION_KEY;
if (!keyHex) {
  if (production) throw new Error('Set KEYRELAY_ENCRYPTION_KEY before starting in production mode.');
  const keyPath = dbPath + '.dev-key';
  try {
    writeFileSync(keyPath, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  console.warn('Using a local-only auto-generated encryption key. Set KEYRELAY_ENCRYPTION_KEY for any real deployment.');
  keyHex = readFileSync(keyPath, 'utf8').trim();
}
if (!/^[a-f0-9]{64}$/i.test(keyHex)) throw new Error('KEYRELAY_ENCRYPTION_KEY must be 64 hexadecimal characters.');
const vault = createVault(dbPath, Buffer.from(keyHex, 'hex'));
vault.cleanup(Date.now());
setInterval(() => vault.cleanup(Date.now()), 60_000).unref();
const app = createApp(vault, { secureCookies, trustProxy, dev });

if (dev) {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
} else {
  const webRoot = resolve('dist/web');
  app.use(express.static(webRoot, { index: false }));
  app.get('/{*page}', (_req, res) => {
    res.set('Cache-Control', 'no-store').sendFile(resolve(webRoot, 'index.html'));
  });
}

const host = process.env.HOST ?? '0.0.0.0';
app.listen(port, host, () => console.log('KeyRelay listening on port ' + port));
