import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { drillPath, exists, plainDirectory, resetUnbuilt, selectDrill } from '../src/drill/storage.js';
import { withDirectory } from './fixtures/repo.js';

it('keeps only two owned drills, never deletes an unmarked folder, and resumes until finished', async () => {
  await withDirectory(async cwd => {
    const base = drillPath(cwd);
    await mkdir(base, { recursive: true });
    const foreign = join(base, '1000000000000-00000000-0000-0000-0000-000000000000');
    await mkdir(foreign);
    await writeFile(join(foreign, 'keep'), 'not ours');
    const first = await selectDrill(base, false);
    expect(await selectDrill(base, false)).toBe(first);
    const second = await selectDrill(base, true);
    expect(second).not.toBe(first);
    await writeFile(join(second, '.finished'), 'DRILL complete\n');
    const third = await selectDrill(base, false);
    expect(third).not.toBe(second);
    expect(await exists(first)).toBe(false);
    expect(await exists(second)).toBe(true);
    expect(await readFile(join(foreign, 'keep'), 'utf8')).toBe('not ours');
    expect((await readdir(base)).filter(name => /^\d{13}-/u.test(name))).toHaveLength(3);
  });
});

it('refuses runs directories and forged pointers and only resets marked fixtures', async () => {
  await withDirectory(async cwd => {
    expect(() => drillPath(join(cwd, 'runs'))).toThrow('refuses to write to runs');
    const base = drillPath(cwd);
    await mkdir(base, { recursive: true });
    await writeFile(join(base, 'active.json'), JSON.stringify('../runs'));
    await expect(selectDrill(base, false)).rejects.toThrow('active folder is invalid');
    await expect(resetUnbuilt(cwd)).rejects.toThrow('unmarked');
    const root = await selectDrill(base, true);
    await mkdir(join(root, 'repository'));
    await writeFile(join(root, 'repository', 'incomplete'), 'DRILL');
    await resetUnbuilt(root);
    expect(await exists(join(root, 'repository'))).toBe(false);
    expect(await exists(join(root, '.ripcord-drill'))).toBe(true);
    await writeFile(join(root, 'not-a-directory'), 'DRILL');
    await expect(plainDirectory(join(root, 'not-a-directory'))).rejects.toThrow('not links');
  });
});
