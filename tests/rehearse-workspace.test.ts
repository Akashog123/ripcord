import { readdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { Hub } from '../src/git/hub.js';
import { runProcess } from '../src/process/run-process.js';
import { Workspace } from '../src/target/workspace.js';
import { target, withRepo } from './fixtures/repo.js';

vi.setConfig({ testTimeout: 90_000 });

function installFailure(stderr: string, timedOut = false) {
  return { exitCode: 1, signal: null, stdout: '', stderr, timedOut,
    aborted: false, truncated: false, lingering: false, durationMs: 0 };
}

vi.mock('node:fs/promises', async original => {
  const fs = await original<typeof import('node:fs/promises')>();
  return { ...fs, rename: vi.fn(fs.rename) };
});
vi.mock('../src/process/run-process.js', async original => {
  const process = await original<typeof import('../src/process/run-process.js')>();
  return { ...process, runProcess: vi.fn<typeof process.runProcess>(options => options.args.includes('--ignore-scripts')
    ? Promise.resolve({ exitCode: 0, signal: null, stdout: '', stderr: '', timedOut: false,
      aborted: false, truncated: false, lingering: false, durationMs: 0 }) : process.runProcess(options)) };
});

afterEach(async () => {
  const real = await vi.importActual<typeof import('../src/process/run-process.js')>('../src/process/run-process.js');
  vi.mocked(runProcess).mockImplementation(options => options.args.includes('--ignore-scripts')
    ? Promise.resolve({ ...installFailure(''), exitCode: 0 }) : real.runProcess(options));
});

test.each(['ENOTFOUND registry.npmjs.org', 'EAI_AGAIN registry.npmjs.org', 'ECONNREFUSED 127.0.0.1',
  'ETIMEDOUT', 'HTTP 503 Service Unavailable', 'E429 Too Many Requests', 'fetch failed', 'timeout'])('Package installation postpones a download outage: %s', async reason => {
  await withRepo(async repo => {
    const base = await repo.commit('install manifest', { 'package.json': '{"name":"target","version":"1.0.0"}' });
    const open = vi.spyOn(Hub, 'open').mockResolvedValueOnce(repo.hub);
    const real = await vi.importActual<typeof import('../src/process/run-process.js')>('../src/process/run-process.js');
    let installs = 0;
    vi.mocked(runProcess).mockImplementation(options => {
      if (!options.args.includes('--ignore-scripts')) return real.runProcess(options);
      installs++;
      return Promise.resolve(installs === 1 ? installFailure(reason, reason === 'timeout') : { ...installFailure(''), exitCode: 0 });
    });
    try {
      const workspace = await Workspace.open({ path: join(repo.root, 'workspace'), target });
      await expect(workspace.prepare(base)).rejects.toMatchObject({ name: 'Unavailable', message: 'Dependency packages could not be downloaded' });
      expect(await readdir(join(repo.root, 'workspace', 'deps'))).toEqual([]);
      await workspace.prepare(base);
      expect(installs).toBe(2);
    } finally { open.mockRestore(); }
  });
});

test('A non-network installation failure remains an ordinary error', async () => {
  await withRepo(async repo => {
    const base = await repo.commit('invalid manifest', { 'package.json': '{"name":"target","version":"1.0.0"}' });
    const open = vi.spyOn(Hub, 'open').mockResolvedValueOnce(repo.hub);
    const real = await vi.importActual<typeof import('../src/process/run-process.js')>('../src/process/run-process.js');
    vi.mocked(runProcess).mockImplementation(options => options.args.includes('--ignore-scripts')
      ? Promise.resolve(installFailure('EJSONPARSE Invalid package.json')) : real.runProcess(options));
    try {
      const workspace = await Workspace.open({ path: join(repo.root, 'workspace'), target });
      await expect(workspace.prepare(base)).rejects.toMatchObject({ name: 'Error', message: 'Dependency install did not complete: EJSONPARSE Invalid package.json' });
    } finally { open.mockRestore(); }
  });
});

test.each(['EPERM', 'EBUSY'])('Workspace installation retries a transient %s at the final rename', async code => {
  await withRepo(async repo => {
    const base = await repo.commit('install manifest', { 'package.json': '{"name":"target","version":"1.0.0"}' });
    const open = vi.spyOn(Hub, 'open').mockResolvedValueOnce(repo.hub);
    try {
      const workspace = await Workspace.open({ path: join(repo.root, 'workspace'), target });
      vi.mocked(rename).mockClear();
      vi.mocked(rename).mockRejectedValueOnce(Object.assign(new Error('scanner busy'), { code }));
      const prepared = await workspace.prepare(base);
      expect(prepared.nodeModules).toBe(join(repo.root, 'workspace', 'deps', prepared.hash, 'node_modules'));
      expect(rename).toHaveBeenCalledTimes(2);
      expect(vi.mocked(runProcess).mock.calls.filter(([options]) => options.args.includes('--ignore-scripts'))).toHaveLength(1);
      expect(await workspace.prepare(base)).toEqual(prepared);
      expect(rename).toHaveBeenCalledTimes(2);
    } finally { open.mockRestore(); }
  });
});
