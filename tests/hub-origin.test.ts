import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { Hub } from '../src/git/hub.js';
import { rawOutput, runProcess } from '../src/process/run-process.js';
import { repository } from './helpers.js';
import { withHub } from './hub-fixture.js';

vi.mock('../src/process/run-process.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/process/run-process.js')>();
  return { ...actual, runProcess: vi.fn(actual.runProcess) };
});

test.each(['valid', 'invalid'] as const)('a missing hub discards its %s old backup before cloning another origin', async state => {
  await withHub(async ({ hub, path, origin }) => {
    const oldBackup = await readFile(`${hub.path}.config`);
    await rm(hub.path, { recursive: true });
    if (state === 'invalid') await writeFile(`${hub.path}.config`, 'interrupted old backup');
    const newOrigin = join(path, 'new-origin');
    const source = await repository(newOrigin);
    const actual = await vi.importActual<typeof import('../src/process/run-process.js')>('../src/process/run-process.js');
    let cloned = false;
    const spy = vi.mocked(runProcess).mockImplementation(async options => {
      if (options.args.includes('clone')) {
        cloned = true;
        await expect(readFile(`${hub.path}.config`)).rejects.toMatchObject({ code: 'ENOENT' });
      }
      return actual.runProcess(options);
    });
    let reopened: Hub;
    try { reopened = await Hub.open({ path: hub.path, origin: newOrigin, redact: rawOutput }); }
    finally { spy.mockRestore(); }
    expect(cloned).toBe(true);
    expect(await reopened.git.run(['remote', 'get-url', 'origin'])).toBe(newOrigin + '\n');
    expect(await reopened.git.resolveCommit('refs/heads/main')).toBe(source.sha);
    const newBackup = await readFile(`${hub.path}.config`);
    expect(newBackup).not.toEqual(oldBackup);
    expect(newBackup).toEqual(await readFile(join(hub.path, 'config')));
    const restarted = await Hub.open({ path: hub.path, origin: newOrigin, redact: rawOutput });
    expect(await restarted.recover()).toEqual([]);
    expect(await restarted.git.run(['remote', 'get-url', 'origin'])).not.toBe(origin + '\n');
  });
});

test('an existing hub origin mismatch names the folder and tells the person how to restart without changing its backup', async () => {
  await withHub(async ({ hub, path, origin }) => {
    const backup = await readFile(`${hub.path}.config`);
    const other = join(path, 'other-origin');
    await expect(Hub.open({ path: hub.path, origin: other, redact: rawOutput }))
      .rejects.toThrow(`Hub origin does not match at ${hub.path}. Delete this folder and start again.`);
    expect(await readFile(`${hub.path}.config`)).toEqual(backup);
    expect(await readFile(join(hub.path, 'config'))).toEqual(backup);
    expect(await hub.git.run(['remote', 'get-url', 'origin'])).toBe(origin + '\n');
  });
});
