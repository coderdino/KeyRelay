import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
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

it('binds dev to loopback and refuses database, key, env and data files', async () => {
  directory = await mkdtemp(join(process.cwd(), '.keyrelay-dev-test-'));
  const database = join(directory, 'vault[fixture].sqlite');
  await mkdir(join(directory, 'data'));
  await writeFile(join(directory, 'data', 'fixture.txt'), 'dummy');
  await writeFile(join(directory, '.env.local'), 'DUMMY=fixture');
  const env = { ...process.env, PORT: '0', KEYRELAY_DB_PATH: database };
  delete (env as NodeJS.ProcessEnv).HOST;
  delete (env as NodeJS.ProcessEnv).KEYRELAY_ENCRYPTION_KEY;
  child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env });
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
  const files = [database, database + '-wal', database + '-shm', database + '.dev-key', join(directory, '.env.local'), join(directory, 'data', 'fixture.txt')];
  for (const file of files) {
    const route = '/' + relative(process.cwd(), file).split('/').map(encodeURIComponent).join('/');
    expect((await fetch(url + route)).status, route).toBe(403);
  }
  expect((await fetch(url + '/@fs/' + database + '?raw&import')).status).toBe(403);
}, 15_000);
