import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { runProcess } from '../src/process/run-process.js';
import { commit, repository } from './helpers.js';
import { withHub } from './hub-fixture.js';

vi.mock('../src/process/run-process.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/process/run-process.js')>();
  return { ...actual, runProcess: vi.fn(actual.runProcess) };
});

test('clone and release tag fetch allow fifteen minutes without changing branch refs or other call limits', async () => {
  await withHub(async ({ hub, path }) => {
    const calls = vi.mocked(runProcess).mock.calls;
    expect(calls.find(([options]) => options.args.includes('clone'))?.[0].timeoutMs).toBe(900_000);
    const releasesPath = join(path, 'releases');
    const releases = await repository(releasesPath);
    await writeFile(join(releasesPath, 'tracked.txt'), 'release content');
    const released = await commit(releases.git, 'release');
    await releases.git.run(['tag', 'v-release', released]);
    await releases.git.run(['branch', 'release-only', released]);
    const branches = await hub.git.run(['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads/', 'refs/remotes/']);
    await hub.fetchTags(releasesPath);
    expect(await hub.git.resolveCommit('refs/tags/v-release')).toBe(released);
    await releases.git.run(['tag', '--force', 'v-release', releases.sha]);
    await hub.fetchTags(releasesPath);
    expect(await hub.git.resolveCommit('refs/tags/v-release')).toBe(releases.sha);
    await releases.git.run(['tag', '-d', 'v-release']);
    await releases.git.run(['tag', 'v-release/one', released]);
    await hub.fetchTags(releasesPath);
    expect(await hub.git.resolveCommit('refs/tags/v-release/one')).toBe(released);
    expect(await hub.git.run(['for-each-ref', '--format=%(refname)', 'refs/tags/'])).not.toMatch(/^refs\/tags\/v-release$/mu);
    expect(await hub.git.run(['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads/', 'refs/remotes/'])).toBe(branches);
    const tagFetch = calls.find(([options]) => options.args.includes('+refs/tags/*:refs/tags/*'))?.[0];
    expect(tagFetch?.timeoutMs).toBe(900_000);
    expect(tagFetch?.args).toEqual(expect.arrayContaining(['--prune', '--no-tags', '--refmap=', '--', releasesPath]));
    await hub.fetch();
    const branchFetch = calls.find(([options]) => options.args.includes('+refs/heads/*:refs/remotes/origin/*'))?.[0];
    expect(branchFetch?.timeoutMs).toBe(120_000);
    expect(calls.filter(([options]) => !options.args.includes('clone') && !options.args.includes('+refs/tags/*:refs/tags/*'))
      .every(([options]) => options.timeoutMs === 120_000)).toBe(true);
  });
});
