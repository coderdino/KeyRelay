import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { afterAll, expect, it } from 'vitest';

let child: ChildProcess | undefined;
let directory: string | undefined;
afterAll(async () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exit = once(child, 'exit');
    child.kill();
    await exit;
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

it('serves dev under a data ancestor while denying the vault, env files and project data directory', async () => {
  directory = await mkdtemp(join(process.cwd(), '.keyrelay-dev-test-'));
  const project = join(directory, 'data', 'checkout');
  const database = join(project, 'vault[fixture].sqlite');
  await mkdir(join(project, 'data'), { recursive: true });
  await Promise.all(['server', 'web', 'index.html', 'package.json', 'vite.config.ts'].map(path =>
    cp(path, join(project, path), { recursive: true })));
  await writeFile(join(project, 'data', 'fixture.txt'), 'dummy');
  await writeFile(join(project, '.env.local'), 'DUMMY=fixture');
  const env = { ...process.env, PORT: '0', KEYRELAY_DB_PATH: database };
  delete (env as NodeJS.ProcessEnv).HOST;
  delete (env as NodeJS.ProcessEnv).KEYRELAY_ENCRYPTION_KEY;
  child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { cwd: project, env });
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('KeyRelay dev server did not start')), 10_000);
    child!.once('error', error => { clearTimeout(timer); reject(error); });
    child!.once('exit', code => { clearTimeout(timer); reject(new Error('KeyRelay dev server exited: ' + code)); });
    child!.stdout!.on('data', (data: Buffer) => {
      const match = /KeyRelay listening on ([\d.]+):(\d+)/.exec(data.toString());
      if (!match) return;
      clearTimeout(timer);
      if (match[1] !== '127.0.0.1') reject(new Error('Dev server is not bound to loopback'));
      else resolve('http://' + match[0].split(' ').at(-1));
    });
  });
  expect((await fetch(url)).status).toBe(200);
  const frontend = await fetch(url + '/web/main.tsx');
  expect(frontend.status).toBe(200);
  expect(frontend.headers.get('content-type')).toContain('javascript');
  for (const path of ['/s/', '/s/legacy-fixture']) {
    const share = await fetch(url + path, { headers: { 'User-Agent': 'Slackbot-LinkExpanding', 'Sec-Purpose': 'prefetch' } });
    expect(share.status).toBe(200);
    expect(share.headers.get('cache-control')).toBe('no-store');
    expect(share.headers.get('referrer-policy')).toBe('no-referrer');
    expect(share.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    const html = await share.text();
    expect(html).toContain('property="og:title" content="Private one-time share · KeyRelay"');
    expect(html).toContain('<noscript>');
    expect(html).not.toContain('legacy-fixture');
    const head = await fetch(url + path, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  }
  const files = [database, database + '-wal', database + '-shm', database + '.dev-key', join(project, '.env.local'), join(project, 'data', 'fixture.txt')];
  for (const file of files) {
    const route = '/' + relative(project, file).split('/').map(encodeURIComponent).join('/');
    expect((await fetch(url + route)).status, route).toBe(403);
  }
  expect((await fetch(url + '/@fs/' + database + '?raw&import')).status).toBe(403);
}, 15_000);
