import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { undoStored } from '../src/cli/live-undo.js';
import { storedCard } from '../src/cli/read.js';
import { locations } from '../src/cli/paths.js';
import { Ledger } from '../src/durable/ledger.js';
import { createGitHub } from '../src/github/github.js';
import { createSonarClient } from '../src/sonar/client.js';
import { Workspace } from '../src/target/workspace.js';
import { loadTarget } from '../src/target/target.js';
import { measureBaseline } from '../src/rehearse/baseline.js';
import { createEvidence } from '../src/pipeline/tools.js';
import { json } from '../src/pipeline/state.js';
import { makeCard, emptyNight } from './fixtures/report-night.js';
import { terminal } from './fixtures/cli-world.js';
import { oldTest, target, withRepo, type Repo } from './fixtures/repo.js';

vi.mock('../src/cli/read.js', () => ({ storedCard: vi.fn() }));
vi.mock('../src/target/workspace.js', () => ({ Workspace: { open: vi.fn() } }));
vi.mock('../src/target/target.js', async original => ({ ...await original<typeof import('../src/target/target.js')>(), loadTarget: vi.fn() }));
vi.mock('../src/github/github.js', async original => ({ ...await original<typeof import('../src/github/github.js')>(), createGitHub: vi.fn() }));
vi.mock('../src/sonar/client.js', () => ({ createSonarClient: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

async function merge(repo: Repo, main: string, final: string): Promise<string> {
  const folder = await repo.hub.folder(main, { root: join(repo.root, 'merges'), label: 'merge' });
  try {
    await folder.git.run(['-c', 'user.name=Tester', '-c', 'user.email=test@localhost', 'merge', '--no-commit', '--no-ff', final]);
    const tree = (await folder.git.run(['write-tree'])).trim();
    return (await repo.hub.git.run(['-c', 'user.name=Tester', '-c', 'user.email=test@localhost', 'commit-tree', tree,
      '-p', main, '-p', final, '-m', 'Merge rollback'])).trim();
  } finally { await repo.hub.close(folder); }
}

async function sequence(repo: Repo, damaged: boolean): Promise<void> {
  const core = await repo.commit('core', {
    'src/core.mjs': 'export const value = 1;\n',
    'test/core.mjs': "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { value } from '../src/core.mjs';\ntest('main still works', () => assert.equal(value, 1));\n",
  });
  const first = await repo.commit('first change', { 'src/first.mjs': 'export const first = 1;\n', 'test/first.mjs': oldTest });
  const firstChange = await repo.change(first);
  const base = await repo.commit('second change', { 'src/second.mjs': 'export const second = 1;\n', 'test/second.mjs': oldTest });
  const secondChange = await repo.change(base);
  const author = { name: 'Tester', email: 'test@localhost' };
  const firstFinal = (await repo.hub.compose({ base, take: [{ from: core, paths: ['src/first.mjs', 'test/first.mjs'] }], message: 'Undo first', author })).commit;
  let secondFinal = (await repo.hub.compose({ base, take: [{ from: first, paths: ['src/second.mjs', 'test/second.mjs'] }], message: 'Undo second', author })).commit;
  if (damaged) {
    const broken = await repo.commit('damage main', { 'src/core.mjs': 'export const value = 0;\n' });
    secondFinal = (await repo.hub.compose({ base: secondFinal, take: [{ from: broken, paths: ['src/core.mjs'] }], message: 'Damaged undo', author })).commit;
  }
  const cards = [makeCard(1, 'ready', { base, final: firstFinal, commit: first, name: firstChange.name,
    pull: { number: 1, url: 'https://github.com/test/repository/pull/1', draft: false } }),
  makeCard(2, 'ready', { base, final: secondFinal, commit: base, name: secondChange.name,
    pull: { number: 2, url: 'https://github.com/test/repository/pull/2', draft: false } })];
  const paths = locations(repo.root, {}), root = join(repo.root, 'folders');
  const baseline = await measureBaseline({ hub: repo.hub, base, root, target });
  const evidence = await createEvidence(join(paths.state, 'evidence')).write('night/shared/baseline.json', baseline);
  const facts = { ...emptyNight(), base, cards };
  {
    using ledger = new Ledger(join(paths.state, 'state.db'), { outcomes: ['ready'] });
    ledger.startShift({ id: facts.shift, mode: 'live', baseCommit: base, plannedEnd: new Date(Date.now() + 3600_000) });
    ledger.appendEvent({ shift: facts.shift, kind: 'advisories-known', level: 'INFO',
      message: 'Published advisory ids recorded for this night.', data: { ids: [] } });
    for (const change of [firstChange, secondChange]) ledger.addItem({ shift: facts.shift, name: change.name, title: change.title,
      payload: json({ base, change, baseline: evidence }) });
  }
  let main = base;
  const merged = new Map<number, string>();
  const mergePullRequest = vi.fn(async ({ number, head }: { number: number; head: string }) => {
    main = await merge(repo, main, head);
    merged.set(number, main);
    return main;
  });
  vi.mocked(createGitHub).mockReturnValue({
    securityAdvisories: () => Promise.resolve([]),
    baseHead: () => Promise.resolve(main), mergePullRequest, mergeCommit: (number: number) => Promise.resolve(merged.get(number) ?? null),
    pullRequest: (number: number) => Promise.resolve({ state: merged.has(number) ? 'MERGED' : 'OPEN', headRefOid: cards[number - 1]?.final, baseRefName: 'main' }),
  } as unknown as ReturnType<typeof createGitHub>);
  vi.mocked(createSonarClient).mockReturnValue({ gate: () => Promise.resolve({ status: 'OK' }) } as unknown as ReturnType<typeof createSonarClient>);
  vi.mocked(storedCard).mockImplementation((_paths, query) => {
    const card = cards.find(card => card.name === query);
    if (!card) throw new Error('Missing fixture card');
    return Promise.resolve({ facts, card });
  });
  vi.mocked(loadTarget).mockReturnValue(target);
  vi.spyOn(Workspace, 'open').mockResolvedValue({ hub: repo.hub, prepare: () => Promise.resolve({ root, nodeModules: join(repo.root, 'node_modules') }) } as unknown as Workspace);
  const runGit = repo.hub.git.run.bind(repo.hub.git);
  vi.spyOn(repo.hub.git, 'run').mockImplementation((args, options) => args.includes('fetch') ? Promise.resolve('') : runGit(args, options));
  const run = (index: number) => undoStored(paths, { TARGET_REPO_PATH: repo.root }, cards[index]?.name ?? '', true, terminal().output);
  await run(0);
  expect(merged.size).toBe(1);
  if (damaged) {
    const refused = run(1);
    await expect(refused).rejects.toMatchObject({ exitCode: 3 });
    await expect(refused).rejects.toThrow('main still works');
    expect(mergePullRequest).toHaveBeenCalledOnce();
  } else {
    await run(1);
    expect(merged.size).toBe(2);
    await run(1);
    expect(mergePullRequest).toHaveBeenCalledTimes(2);
    expect((await repo.hub.git.run(['ls-tree', '-r', '--name-only', main])).split('\n')).not.toContain('test/first.mjs');
  }
}

it.each([false, true])('merges two ready rollbacks of one night sequentially, refusing only real main damage: %s', async damaged => {
  await withRepo(repo => sequence(repo, damaged));
}, 90_000);
