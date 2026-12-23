import { expect, test, vi } from 'vitest';
import { createGit, GitError } from '../src/git/git.js';
import { runProcess } from '../src/process/run-process.js';
import { createRedactor } from '../src/redact.js';
import { changeTitle, listChanges } from '../src/changes/history.js';
import { oldTest, ownTest, source, target, withChange, withRepo } from './fixtures/repo.js';

vi.setConfig({ testTimeout: 90_000 });

test('The final subject suffix identifies a relanded pull request', async () => {
  await withRepo(async repo => {
    const base = await repo.commit('Reland "Fix parser (#100)" (#105)', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    expect((await listChanges({ hub: repo.hub, base, target })).changes[0]?.pr).toBe(105);
  });
});

test('A conventional fix body is a merge title and only trailing dashed fields are trailers', () => {
  expect(changeTitle('Merge commit from fork', 'Merge commit from fork\n\nfix: validate input\n\nCo-authored-by: Tester', null)).toBe('fix: validate input');
  expect(changeTitle('Merge commit from fork', 'Merge commit from fork\n\nCo-authored-by: Tester\n\nactual title', null)).toBe('Co-authored-by: Tester');
});

test.each([
  ['Read a request\nbody. Keep the rest.', 'Read a request body'],
  ['* fix: first item\n* second item', 'fix: first item'],
  ['First paragraph\ncontinues\n\nIgnored paragraph', 'First paragraph continues'],
  ['word '.repeat(25), 'word '.repeat(20).trimEnd() + ' ...'],
])('A fork title summarizes its first paragraph: %s', (body, expected) => {
  expect(changeTitle('Merge commit from fork', `Merge commit from fork\n\n${body}`, null)).toBe(expected);
});

test('A misdated main-line commit does not hide a recent change behind it', async () => {
  await withChange(async (repo, change) => {
    const tree = (await repo.git.run(['rev-parse', `${repo.head}^{tree}`])).trim();
    const git = createGit({ gitDir: repo.hub.path, redact: createRedactor([]), runner: options => runProcess({ ...options,
      env: { ...options.env, GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2000-01-01T00:00:00Z' } }) });
    const old = (await git.run(['-c', 'user.name=Tester', '-c', 'user.email=test@localhost', 'commit-tree', tree, '-p', repo.head, '-m', 'wrong clock'])).trim();
    const base = await repo.commit('recent main', {}, [old]);
    expect((await listChanges({ hub: repo.hub, base, target })).changes.map(entry => entry.commit)).toContain(change.commit);
  });
});

test('The fiftieth commit after a misdated commit is still inspected', async () => {
  await withChange(async (repo, change) => {
    const entry = (commit: string, date: string): string => '\0RIPCORD\0' + [commit, repo.initial, date, 'Tester', 'repair', 'repair', '\nsrc/a.mjs', 'test/a.mjs', ''].join('\0');
    const entries = Array.from({ length: 50 }, (_, index) => entry(String(index + 1).padStart(40, '0'), '2000-01-01T00:00:00Z'));
    entries.push(entry(change.commit, change.date));
    const run = repo.hub.git.run.bind(repo.hub.git);
    vi.spyOn(repo.hub.git, 'run').mockImplementation((args, options) => {
      if (!args.some(arg => arg.startsWith('--format=%x00RIPCORD'))) return run(args, options);
      const skip = Number(args.find(arg => arg.startsWith('--skip='))?.slice(7) ?? 0);
      const count = Number(args.find(arg => arg.startsWith('--max-count='))?.slice(12) ?? 50);
      return Promise.resolve(entries.slice(skip, skip + count).join(''));
    });
    const result = await listChanges({ hub: repo.hub, base: change.commit, target });
    expect(result.changes.map(item => item.commit)).toContain(change.commit);
    expect(result.excluded['old']).toBe(50);
  });
});

test('A source diff beyond the Git output limit excludes only that change', async () => {
  await withChange(async (repo, earlier) => {
    const base = await repo.commit('large repair (#43)', { 'src/a.mjs': source(3) + `// ${'x'.repeat(4_300_000)}\n`,
      'test/a.mjs': oldTest + ownTest + '// more coverage\n' });
    const run = vi.spyOn(repo.hub.git, 'run');
    const result = await listChanges({ hub: repo.hub, base, target });
    expect(result.excluded['too-large']).toBe(1);
    expect(result.changes.map(change => change.commit)).toEqual([earlier.commit]);
    expect(run.mock.calls.some(([args]) => args.includes('diff') && args.includes(base) && args.includes('--unified=0'))).toBe(true);
  });
});

test('All changed paths count toward the command-line cap without hiding a normal fix', async () => {
  await withChange(async (repo, earlier) => {
    const documents = Object.fromEntries(Array.from({ length: 200 }, (_, index) =>
      [`docs/${String(index)}-${'long-document-name-'.repeat(5)}.md`, 'notes\n']));
    expect(Object.keys(documents).reduce((size, file) => size + file.length + 1, 0)).toBeGreaterThan(16_000);
    const base = await repo.commit('repair with many documents (#43)', {
      'src/a.mjs': source(3), 'test/a.mjs': oldTest + ownTest + '// coverage\n', ...documents,
    });
    const run = vi.spyOn(repo.hub.git, 'run');
    const result = await listChanges({ hub: repo.hub, base, target });
    expect(result.excluded['too-large']).toBe(1);
    expect(result.changes.map(entry => entry.commit)).toEqual([earlier.commit]);
    expect(run.mock.calls.some(([args]) => args.includes('diff') && args.includes(base) && args.includes('--unified=0'))).toBe(false);
  });
});

test('A large branch merge keeps both side fixes and excludes only its oversized change', async () => {
  await withRepo(async repo => {
    const first = await repo.commit('first fix (#41)', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const documents = Object.fromEntries(Array.from({ length: 200 }, (_, index) =>
      [`docs/${String(index)}-${'long-document-name-'.repeat(5)}.md`, 'notes\n']));
    const big = await repo.commit('large fix (#42)', { ...documents, 'src/a.mjs': source(3), 'test/a.mjs': oldTest + ownTest + '// large\n' });
    const last = await repo.commit('second fix (#43)', { 'src/a.mjs': source(4), 'test/a.mjs': oldTest + ownTest + '// last\n' });
    const merge = await repo.commit('Merge next', {}, [repo.initial, last]);
    const run = repo.hub.git.run.bind(repo.hub.git);
    vi.spyOn(repo.hub.git, 'run').mockImplementation(async (args, options) => {
      const output = await run(args, options);
      if (!args.includes(merge) || !args.some(arg => arg.startsWith('--format=%x00RIPCORD'))) return output;
      const duplicate = await run(args.map(arg => {
        if (arg === merge) return big;
        return arg.startsWith('--max-count=') ? '--max-count=1' : arg;
      }), options);
      return output + duplicate;
    });
    const result = await listChanges({ hub: repo.hub, base: merge, target });
    expect(result.changes.map(change => change.commit)).toEqual([last, first]);
    expect(result.excluded['branch-merge']).toBe(1);
    expect(result.excluded['too-large']).toBe(1);
  });
});

test('An oversized history record reached twice is counted only once', async () => {
  await withChange(async (repo, change) => {
    const run = repo.hub.git.run.bind(repo.hub.git);
    vi.spyOn(repo.hub.git, 'run').mockImplementation((args, options) => {
      const skip = Number(args.find(arg => arg.startsWith('--skip='))?.slice(7) ?? 0);
      if (args.some(arg => arg.startsWith('--format=%x00RIPCORD'))) {
        if (skip < 2) return Promise.reject(new GitError('git log', 'output limit', 0));
        return Promise.resolve('');
      }
      if (args.includes('--format=%H')) return Promise.resolve(change.commit);
      return run(args, options);
    });
    const result = await listChanges({ hub: repo.hub, base: change.commit, target });
    expect(result.changes).toEqual([]);
    expect(result.excluded['too-large']).toBe(1);
  });
});

test('An oversized chore keeps its title exclusion', async () => {
  await withRepo(async repo => {
    const documents = Object.fromEntries(Array.from({ length: 200 }, (_, index) =>
      [`docs/${String(index)}-${'long-document-name-'.repeat(5)}.md`, 'notes\n']));
    const base = await repo.commit('chore: many documents', { ...documents, 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const result = await listChanges({ hub: repo.hub, base, target: { ...target, skipTitles: ['^chore:'] } });
    expect(result.excluded['title']).toBe(1);
    expect(result.excluded['too-large']).toBeUndefined();
  });
});

test('Large documentation is not read when looking for code advisory patterns', async () => {
  await withChange(async repo => {
    const base = await repo.commit('repair with large docs (#43)', { 'src/a.mjs': source(3),
      'test/a.mjs': oldTest + ownTest + '// more coverage\n', 'docs/large.md': 'CVE-2020-8192\n'.repeat(350_000) });
    const result = await listChanges({ hub: repo.hub, base, target });
    expect(result.changes[0]).toMatchObject({ commit: base, flaw: null });
    expect(result.excluded['too-large']).toBeUndefined();
  });
});

test.concurrent('A squash commit retains its pull request number and parent', async () => {
  await withChange(async (repo, change) => {
    const result = await listChanges({ hub: repo.hub, base: repo.head, target });
    expect(result.changes).toMatchObject([{ commit: change.commit, parent: repo.initial, pr: 42, merge: false }]);
    expect(result.changes[0]?.files).toEqual({ source: ['src/a.mjs'], tests: ['test/a.mjs'], other: [] });
  });
});

test.concurrent('A merge commit is described against its first parent', async () => {
  await withRepo(async repo => {
    const feature = await repo.commit('feature', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const merge = await repo.commit('Merge pull request #7 from team/fix', {}, [repo.initial, feature]);
    const result = await listChanges({ hub: repo.hub, base: merge, target });
    expect(result.changes).toMatchObject([{ commit: merge, parent: repo.initial, pr: 7, merge: true }]);
    expect(result.changes).toHaveLength(1);
  });
});

test.concurrent('A commit without a pull request number remains eligible', async () => {
  await withRepo(async repo => {
    const commit = await repo.commit('repair the parser', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const result = await listChanges({ hub: repo.hub, base: commit, target });
    expect(result.changes).toMatchObject([{ commit, pr: null }]);
  });
});

test.concurrent('An advisory in the commit message is retained', async () => {
  await withRepo(async repo => {
    const commit = await repo.commit('repair (#9)\n\nResolves GHSA-abcd-1234-efgh', {
      'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest,
    });
    const result = await listChanges({ hub: repo.hub, base: commit, target });
    expect(result.changes[0]?.flaw).toBe('GHSA-abcd-1234-efgh');
    expect(result.changes[0]?.flawFrom).toBe('message');
  });
});

test.concurrent('The first release containing the change is named', async () => {
  await withChange(async (repo, change) => {
    await repo.git.run(['tag', 'v1', change.commit]);
    const base = await repo.commit('later work', { 'src/a.mjs': source(2) + 'export const later = 3;\n' });
    await repo.git.run(['tag', 'v2', base]);
    const result = await listChanges({ hub: repo.hub, base, target });
    expect(result.changes[0]?.releasedIn).toBe('v1');
  });
});

test.concurrent('A dependency change is marked as changed packages', async () => {
  await withRepo(async repo => {
    const commit = await repo.commit('dependency repair (#8)', {
      'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest,
      'package.json': '{"dependencies":{"example":"2"}}\n',
    });
    const result = await listChanges({ hub: repo.hub, base: commit, target });
    expect(result.changes[0]?.packages).toBe(true);
  });
});

test.concurrent('Changing package scripts alone does not mark dependencies as changed', async () => {
  await withRepo(async repo => {
    await repo.commit('package setup', { 'package.json': '{"dependencies":{"example":"1"},"scripts":{"test":"old"}}\n' });
    const commit = await repo.commit('repair scripts (#8)', {
      'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest,
      'package.json': '{"scripts":{"test":"new"},"dependencies":{"example":"1"}}\n',
    });
    const result = await listChanges({ hub: repo.hub, base: commit, target });
    expect(result.changes[0]?.packages).toBe(false);
  });
});

test.concurrent('A change to tests alone is excluded as having no source', async () => {
  await withRepo(async repo => {
    const base = await repo.commit('tests only (#5)', { 'test/a.mjs': oldTest + ownTest });
    const result = await listChanges({ hub: repo.hub, base, target });
    expect(result.changes).toEqual([]);
    expect(result.excluded['no-source']).toBe(1);
  });
});

test.concurrent('A change that is no longer on the base branch is not listed', async () => {
  await withChange(async (repo, change) => {
    const result = await listChanges({ hub: repo.hub, base: change.parent, target });
    expect(result.changes).toEqual([]);
  });
});

test.each(['repair\n\nReferences pull request #123', 'repair (#123) with more words', 'repair\n\nRelated (#123)'])(
  'Only a recognised subject identifies a pull request: %s', async message => {
    await withRepo(async repo => {
      const base = await repo.commit(message, { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
      expect((await listChanges({ hub: repo.hub, base, target })).changes[0]?.pr).toBeNull();
    });
  });

test('A fork merge keeps the first body line as its title without adopting a body PR number', async () => {
  await withRepo(async repo => {
    const base = await repo.commit('Merge commit from fork\n\nRepair validation (#123)', {
      'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest,
    });
    expect((await listChanges({ hub: repo.hub, base, target })).changes[0])
      .toMatchObject({ title: 'Repair validation (#123)', pr: null });
  });
});

test('Eligible changes beyond the limit are counted without counting unrelated commits as limited', async () => {
  await withChange(async repo => {
    await repo.commit('docs only', { 'README.md': 'documentation' });
    const base = await repo.commit('second repair (#43)', { 'src/a.mjs': source(3), 'test/a.mjs': oldTest + ownTest + '// another test\n' });
    const result = await listChanges({ hub: repo.hub, base, target: { ...target, limit: 1 } });
    expect(result.changes.map(change => change.commit)).toEqual([base]);
    expect(result.excluded['limit']).toBe(1);
    expect(result.excluded['no-source']).toBe(1);
  });
});
