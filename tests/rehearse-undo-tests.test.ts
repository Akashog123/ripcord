import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { Verdict } from '../src/durable/errors.js';
import { undoTests } from '../src/rehearse/undo-tests.js';
import { oldTest, ownTest, source, target, withFolder, withRepo } from './fixtures/repo.js';

vi.setConfig({ testTimeout: 90_000 });

const original = Buffer.from([0, 255, 128, 65, 13, 10, 254]);
const updated = Buffer.from([0, 254, 129, 66, 13, 10, 255]);

test('A whole binary test fixture is restored byte for byte through Git', async () => {
  await withRepo(async repo => {
    const path = join(repo.working, 'test/data.bin');
    await writeFile(path, original);
    await repo.commit('old binary fixture');
    await writeFile(path, updated);
    const base = await repo.commit('change binary fixture', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(base);
    const result = await undoTests({ hub: repo.hub, base, change, root: join(repo.root, 'undo-tests'), target });
    expect(result.conflicts).toEqual([]);
    await withFolder(repo, result.commit, async folder => {
      expect(await readFile(join(folder.path, 'test/data.bin'))).toEqual(original);
      expect(await readFile(join(folder.path, 'src/a.mjs'), 'utf8')).toBe(source(2));
    });
  });
});

test('A binary test fixture with a conflict is a verdict rather than decoded text', async () => {
  await withRepo(async repo => {
    const path = join(repo.working, 'test/data.bin');
    await writeFile(path, original);
    await repo.commit('old binary fixture');
    await writeFile(path, updated);
    const commit = await repo.commit('change binary fixture', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    await writeFile(path, Buffer.from([0, 253, 130, 67, 13, 10, 252]));
    const base = await repo.commit('later binary fixture');
    await expect(undoTests({ hub: repo.hub, base, change, root: join(repo.root, 'undo-tests'), target })).rejects.toThrow(Verdict);
  });
});
