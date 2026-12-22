import { spawn } from 'node:child_process';
import { lstat, readFile, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, test } from 'vitest';
import { Hub } from '../src/git/hub.js';
import { baseEnv, rawOutput, runProcess } from '../src/process/run-process.js';
import { findProgram } from '../src/process/programs.js';
import { endProcessesUnder } from '../src/process/leftovers.js';
import { withHub } from './hub-fixture.js';
import { verifyCheckout } from './verify-checkout.js';

async function killTree(pid: number): Promise<void> {
  if (process.platform !== 'win32') { process.kill(-pid, 'SIGKILL'); return; }
  const result = await runProcess({ command: findProgram('taskkill', baseEnv(process.env)),
    args: ['/PID', String(pid), '/T', '/F'], cwd: process.cwd(), env: baseEnv(process.env), timeoutMs: 5_000, redact: rawOutput });
  if (result.exitCode !== 0) throw new Error('Could not kill the checkout process tree');
}

async function checkoutInProgress(root: string): Promise<boolean> {
  const names = await readdir(root).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  });
  const name = names.find(item => item.startsWith('crashed-'));
  if (!name) return false;
  const folder = join(root, name);
  const files = (await readdir(folder)).filter(item => item.startsWith('small-'));
  if (files.length < 50 || files.length >= 5000) return false;
  const metadata = (await readFile(join(folder, '.git'), 'utf8')).trim().slice('gitdir: '.length);
  try { return (await lstat(join(resolve(folder, metadata), 'index.lock'))).isFile(); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function stopFixture(child: ReturnType<typeof spawn>, checkout: boolean): Promise<void> {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  if (checkout) process.kill(child.pid, 'SIGKILL');
  else await killTree(child.pid);
}

async function interrupt(args: string[], ready: string): Promise<void> {
  const child = spawn(process.execPath, ['--import', 'tsx', resolve('tests/hub-crash-child.ts'), ...args, ready], {
    cwd: process.cwd(), env: { ...baseEnv(process.env), NODE_V8_COVERAGE: '' }, shell: false, stdio: 'ignore',
    detached: process.platform !== 'win32',
  });
  const exited = new Promise<void>((resolveExit, reject) => {
    child.once('error', reject);
    child.once('exit', () => { resolveExit(); });
  });
  try {
    const deadline = performance.now() + 8_000;
    for (;;) {
      if (child.exitCode !== null || child.signalCode !== null) throw new Error('Crash fixture exited early');
      if (args[0] === 'folder' && await checkoutInProgress(args[3] ?? '')) break;
      if (args[0] === 'clone' && await cloneReady(ready)) break;
      if (performance.now() >= deadline) throw new Error('Crash fixture did not reach interruption point');
      await delay(1);
    }
  } finally {
    await stopFixture(child, args[0] === 'folder');
    await exited;
  }
}

async function cloneReady(ready: string): Promise<boolean> {
  try { return await readFile(ready, 'utf8') === 'ready'; }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function largeCommit(hub: Hub, parent: string): Promise<string> {
  // Import one pack instead of fsyncing thousands of loose fixture objects before the checkout.
  const input = ['commit refs/heads/crash-fixture', 'committer Ripcord Test <test@example.invalid> 0 +0000',
    'data 17', '5000 small files\n', `from ${parent}`];
  for (let number = 0; number < 5000; number++) {
    const content = `${String(number)}\n`;
    input.push(`M 100644 inline small-${String(number)}.txt`, `data ${String(Buffer.byteLength(content))}`, content);
  }
  await hub.git.run(['fast-import', '--quiet'], { input: input.join('\n') + '\n\ndone\n' });
  return hub.git.resolveCommit('refs/heads/crash-fixture');
}

test.each(['clone', 'folder'] as const)('a kill during %s leaves only disposable state and a clean start succeeds', async mode => {
  await withHub(async ({ hub, path, origin, root, sha }) => {
    const parent = mode === 'folder' ? await largeCommit(hub, sha) : sha;
    const hubPath = mode === 'clone' ? join(path, 'interrupted.git') : hub.path;
    const ready = join(path, `${mode}.ready`);
    await interrupt([mode, hubPath, origin, root, parent], ready);
    let unfinished: string | undefined;
    if (mode === 'clone') {
      expect((await readdir(path)).some(name => name.startsWith('interrupted.git-clone-'))).toBe(true);
    } else {
      const folders = (await readdir(root)).filter(name => name.startsWith('crashed-'));
      expect(folders).toHaveLength(1);
      unfinished = join(root, folders[0] ?? 'missing');
      expect(await readFile(ready, 'utf8')).toBe('starting');
      const files = (await readdir(unfinished)).filter(name => name.startsWith('small-'));
      expect(files.length).toBeGreaterThanOrEqual(50);
      expect(files.length).toBeLessThan(5000);
    }
    const leftovers = await endProcessesUnder([hubPath, root]);
    expect(leftovers.survived).toEqual([]);
    expect(leftovers.foreign).toEqual([]);
    const reopened = await Hub.open({ path: hubPath, origin, redact: rawOutput });
    const recovered = await reopened.recover();
    if (mode === 'clone') {
      expect(recovered.some(item => item.startsWith(`${hubPath}-clone-`))).toBe(true);
      expect((await readdir(path)).some(name => name.startsWith('interrupted.git-clone-'))).toBe(false);
    }
    expect(await reopened.sweep(root)).toEqual([]);
    if (unfinished) await expect(readdir(unfinished)).rejects.toMatchObject({ code: 'ENOENT' });
    const fresh = await reopened.folder(parent, { root, label: 'fresh' });
    expect(await readFile(join(fresh.path, 'tracked.txt'), 'utf8')).toBe('initial\n');
    if (mode === 'folder') {
      expect((await readdir(fresh.path)).filter(name => name.startsWith('small-'))).toHaveLength(5000);
      await verifyCheckout(fresh.git, parent);
    }
    await rm(join(fresh.path, '.git'));
    expect(await reopened.close(fresh)).toEqual({ removed: true });
  });
}, 90_000);
