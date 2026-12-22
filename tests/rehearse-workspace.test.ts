import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { Hub } from '../src/git/hub.js';
import { runProcess } from '../src/process/run-process.js';
import { Workspace } from '../src/target/workspace.js';
import { target, withRepo } from './fixtures/repo.js';

vi.setConfig({ testTimeout: 90_000 });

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
