import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import { GitError } from '../src/git/git.js';
import { baseEnv, rawOutput, runProcess } from '../src/process/run-process.js';
import { author, commit } from './helpers.js';
import { withHub } from './hub-fixture.js';

test('git init damage is restored before snapshot, checkout and the first Git command of a new process', async () => {
  await withHub(async ({ hub, root, sha, origin }) => {
    const original = await readFile(join(hub.path, 'config'));
    const folder = await hub.folder(sha, { root, label: 'init' });
    await folder.git.run(['init']);
    expect(await readFile(join(hub.path, 'config'))).not.toEqual(original);
    expect((await hub.snapshot(folder, { parent: sha, message: 'after init', author })).changed).toEqual([]);
    expect(await readFile(join(hub.path, 'config'))).toEqual(original);
    await folder.git.run(['init']);
    const fresh = await hub.folder(sha, { root, label: 'after-init' });
    expect(await readFile(join(hub.path, 'config'))).toEqual(original);
    await folder.git.run(['init']);
    const module = pathToFileURL(resolve('src/git/hub.ts')).href;
    const code = `const {Hub}=await import(${JSON.stringify(module)});const hub=await Hub.open({path:process.argv[1],origin:process.argv[2],redact:x=>x});console.log(JSON.stringify([await hub.recover(),await hub.recover()]));`;
    const reopened = await runProcess({ command: process.execPath, args: ['--import', 'tsx', '--input-type=module', '-e', code, hub.path, origin],
      cwd: process.cwd(), env: baseEnv(process.env), redact: rawOutput, timeoutMs: 8000 });
    expect(reopened.exitCode).toBe(0);
    expect(reopened.stderr).toBe('');
    expect(JSON.parse(reopened.stdout)).toEqual([['Shared Git configuration restored from backup.'], []]);
    expect(await readFile(join(hub.path, 'config'))).toEqual(original);
    await hub.close(folder);
    await hub.close(fresh);
  });
});

test('Ripcord checkout, snapshot and fetch operations preserve the exact config saved from a real bare clone', async () => {
  await withHub(async ({ hub, root, sha, origin }) => {
    const original = await readFile(join(hub.path, 'config'));
    expect(await readFile(`${hub.path}.config`)).toEqual(original);
    const folder = await hub.folder(sha, { root, label: 'unchanged' });
    expect(await readFile(join(hub.path, 'config'))).toEqual(original);
    await hub.snapshot(folder, { parent: sha, message: 'unchanged', author });
    await hub.fetch();
    await hub.fetchTags(origin);
    expect(await readFile(join(hub.path, 'config'))).toEqual(original);
    expect(await hub.close(folder)).toEqual({ removed: true });
    expect(await hub.recover()).toEqual([]);
    expect(await readFile(`${hub.path}.config`)).toEqual(original);
  });
});

test('a planted default merge driver is removed before the next revert can run it', async () => {
  await withHub(async ({ hub, path, root, sha }) => {
    const source = await hub.folder(sha, { root, label: 'source' });
    await writeFile(join(source.path, 'tracked.txt'), 'changed\n');
    const changed = await hub.snapshot(source, { parent: sha, message: 'change', author });
    await source.git.run(['reset', '--hard', changed.commit]);
    await writeFile(join(source.path, 'tracked.txt'), 'later\n');
    const later = await commit(source.git, 'later conflict');
    const marker = join(path, 'planted-driver');
    await hub.git.run(['config', '--local', 'merge.default', 'planted']);
    await hub.git.run(['config', '--local', 'merge.planted.driver', `echo planted > "${marker.replaceAll('\\', '/')}"`]);
    const fresh = await hub.folder(later, { root, label: 'revert' });
    expect(await hub.git.run(['config', '--local', '--get', 'merge.default'], { allowExitCodes: [1] })).toBe('');
    await expect(fresh.git.run(['revert', '--no-commit', changed.commit])).rejects.toBeInstanceOf(GitError);
    await expect(readFile(marker)).rejects.toMatchObject({ code: 'ENOENT' });
    await hub.close(source);
    await hub.close(fresh);
  });
});

test.each(['merge.default', 'diff.planted.textconv', 'url.planted.insteadOf', 'credential.helper'])('snapshot removes any byte change, including %s', async key => {
  await withHub(async ({ hub, root, sha }) => {
    const folder = await hub.folder(sha, { root, label: 'config' });
    const original = await readFile(join(hub.path, 'config'));
    await hub.git.run(['config', '--local', key, 'planted']);
    await hub.snapshot(folder, { parent: sha, message: 'safe', author });
    expect(await readFile(join(hub.path, 'config'))).toEqual(original);
    expect(await hub.recover()).toEqual(['Shared Git configuration restored from backup.']);
    expect(await hub.recover()).toEqual([]);
    await hub.close(folder);
  });
});
