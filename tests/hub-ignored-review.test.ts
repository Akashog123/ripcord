import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { GitError } from '../src/git/git.js';
import { runProcess } from '../src/process/run-process.js';
import { author } from './helpers.js';
import { withHub } from './hub-fixture.js';

vi.mock('../src/process/run-process.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/process/run-process.js')>();
  return { ...actual, runProcess: vi.fn(actual.runProcess) };
});

test('an oversized ignored listing marks the report incomplete without failing the saved snapshot', async () => {
  await withHub(async ({ hub, root, sha }) => {
    const folder = await hub.folder(sha, { root, label: 'ignored' });
    await writeFile(join(folder.path, 'tracked.txt'), 'saved despite oversized listing');
    const actual = await vi.importActual<typeof import('../src/process/run-process.js')>('../src/process/run-process.js');
    const spy = vi.mocked(runProcess).mockImplementation(options => {
      if (!options.args.includes('--ignored')) return actual.runProcess(options);
      expect(options.args).toContain('--directory');
      return Promise.resolve({ exitCode: 0, signal: null, stdout: 'partial\0\n[... output truncated ...]\nfragment', stderr: '',
        timedOut: false, aborted: false, truncated: true, lingering: false, durationMs: 0 });
    });
    try {
      const saved = await hub.snapshot(folder, { parent: sha, message: 'large ignored report', author });
      expect(saved.ignored).toEqual([]);
      expect(saved.ignoredComplete).toBe(false);
      expect(saved.changed).toEqual(['tracked.txt']);
      expect(await hub.git.run(['show', `${saved.commit}:tracked.txt`])).toBe('saved despite oversized listing');
    } finally { spy.mockRestore(); }
    await hub.close(folder);
  });
});

test.each(['timedOut', 'aborted', 'lingering', 'nonzero'] as const)('an ignored listing %s is still an infrastructure failure', async state => {
  await withHub(async ({ hub, root, sha }) => {
    const folder = await hub.folder(sha, { root, label: 'failure' });
    const actual = await vi.importActual<typeof import('../src/process/run-process.js')>('../src/process/run-process.js');
    const spy = vi.mocked(runProcess).mockImplementation(options => {
      if (!options.args.includes('--ignored')) return actual.runProcess(options);
      return Promise.resolve({ exitCode: state === 'nonzero' ? 1 : 0, signal: null, stdout: '', stderr: 'listing failed',
        timedOut: state === 'timedOut', aborted: state === 'aborted', truncated: true, lingering: state === 'lingering', durationMs: 0 });
    });
    try { await expect(hub.snapshot(folder, { parent: sha, message: 'failure', author })).rejects.toBeInstanceOf(GitError); }
    finally { spy.mockRestore(); }
    await hub.close(folder);
  });
});
