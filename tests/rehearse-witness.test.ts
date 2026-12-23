import { join, sep } from 'node:path';
import { expect, test, vi } from 'vitest';
import { Verdict } from '../src/durable/errors.js';
import { baselineOf, compare } from '../src/rehearse/baseline.js';
import { runSuite } from '../src/rehearse/suite.js';
import { confirm, judge, removedTests, runWitness, suiteNumbers } from '../src/rehearse/witness.js';
import { oldTest, ownTest, source, target, withChange, withRepo, type Repo } from './fixtures/repo.js';
import { comparison, difference, file, record } from './fixtures/results.js';
import { documentCase, errorDocument, errorSource, errorTests } from './fixtures/document-case.js';

vi.setConfig({ testTimeout: 90_000 });

// Keep these tests sequential: Vitest clears all mock histories at each test start.
vi.mock('../src/rehearse/suite.js', async importOriginal => ({
  ...await importOriginal<typeof import('../src/rehearse/suite.js')>(), runSuite: vi.fn(),
}));
const measurement = (): ReturnType<typeof vi.fn<typeof runSuite>> =>
  vi.fn<typeof runSuite>().mockRejectedValue(new Error('Unexpected suite measurement'));
type Measurement = ReturnType<typeof measurement>;
const measurements = new Map<string, Measurement>();
vi.mocked(runSuite).mockImplementation(options => {
  const path = typeof options.folder === 'string' ? options.folder : options.folder.path;
  const entry = [...measurements].find(([root]) => path.startsWith(root + sep));
  if (!entry) throw new Error('No measurement registered for this repository');
  return entry[1](options);
});

async function withMeasurement(repo: Repo, action: (measure: Measurement) => Promise<void>): Promise<void> {
  const measure = measurement();
  measurements.set(repo.root, measure);
  try { await action(measure); }
  finally { measurements.delete(repo.root); }
}

const judgeBaseline = () => {
  const suite = { files: [file([record('old'), record('own', 'pass', { line: 4 }), record('later', 'pass', { line: 5 })])] };
  return baselineOf(suite, suite);
};

test('A recounted failure is damage under its new name, not a second notice or an unstable test', async () => {
  await withRepo(async repo => withMeasurement(repo, async measure => {
    const { change, base } = await documentCase(repo);
    const candidate = await repo.commit('undo source and document', {
      'src/a.mjs': errorSource(false, true), 'docs/Errors.md': errorDocument(false, true),
    });
    const final = await repo.commit('repair counter and own test', { 'test/a.mjs': errorTests(96, false) });
    const counter = (name: string, status: 'pass' | 'fail') => record(`should expose ${name} errors`, status, { line: 7 });
    const documents = record('documents only existing errors', 'pass', { line: 11 });
    const passing = { files: [file([counter('97', 'pass'), documents, record('own error', 'pass', { line: 16 })])] };
    const a = { files: [file([counter('97', 'fail'), documents, record('own error', 'fail', { line: 16 })])] };
    const b = { files: [file([counter('96', 'fail'), documents])] };
    measure.mockResolvedValueOnce(b).mockResolvedValueOnce(a).mockResolvedValueOnce(b).mockResolvedValueOnce(a);
    const result = await runWitness({ hub: repo.hub, base, candidate, final, change,
      root: join(repo.root, 'witness'), target, baseline: baselineOf(passing, passing) });
    expect(result.verdict).toBe('damaged');
    expect(result.damage).toMatchObject([{ kind: 'fail', test: { name: 'should expose 96 errors' } }]);
    expect(result.noticed.map(entry => entry.test?.name)).toEqual(['own error']);
    expect(result.unstable).toEqual([]);
  }));
});

test('A notice with no damage is an exact witness', async () => {
  await withChange(async (repo, change) => {
    const result = await judge({ baseline: judgeBaseline(), a: comparison([difference()]), b: comparison(), hub: repo.hub, base: repo.head, change });
    expect(result.verdict).toBe('exact');
    expect(result.noticed).toHaveLength(1);
    expect(result.added).toBe(1);
  });
});

test('An undo that nobody notices is silent', async () => {
  await withChange(async (repo, change) => {
    const result = await judge({ baseline: judgeBaseline(), a: comparison(), b: comparison(), hub: repo.hub, base: repo.head, change });
    expect(result.verdict).toBe('silent');
    expect(result.noticed).toEqual([]);
    expect(result.damage).toEqual([]);
  });
});

test('Damage only to a later test is tangled and includes the later change title', async () => {
  await withChange(async (repo, change) => {
    const base = await repo.commit('Add the later feature test', {
      'test/a.mjs': oldTest + "test('own', () => {});\ntest('later', () => { throw Error('later'); });\n",
    });
    const damage = difference(record('later', 'fail', { line: 3 }));
    const result = await judge({ baseline: judgeBaseline(), a: comparison(), b: comparison([damage]), hub: repo.hub, base,
      change: { ...change, date: '2999-01-01T00:00:00Z' } });
    expect(result.verdict).toBe('tangled');
    expect(result.damage).toMatchObject([{ age: 'later', commit: base, title: 'Add the later feature test' }]);
  });
});

test('Damage to an older test is damaged', async () => {
  await withChange(async (repo, change) => {
    const result = await judge({ baseline: judgeBaseline(), a: comparison(), b: comparison([difference(record('old', 'fail'))]),
      hub: repo.hub, base: repo.head, change });
    expect(result.verdict).toBe('damaged');
    expect(result.damage).toMatchObject([{ age: 'older', title: 'initial' }]);
  });
});

test('An unexplained crash is unclear even in a test file owned by the change', async () => {
  await withChange(async (repo, change) => {
    const result = await judge({ baseline: judgeBaseline(), a: comparison([difference(undefined, { kind: 'file', key: null, test: null })]),
      b: comparison(), hub: repo.hub, base: repo.head, change });
    expect(result.verdict).toBe('unclear');
    expect(result.noticed).toEqual([]);
  });
});

test('Removing only a subtest introduced by the change is not damage at any depth', async () => {
  await withRepo(async repo => {
    const original = oldTest + "test('outer', async t => {\n  await t.test('old child', () => {});\n});\n";
    await repo.commit('older nested tests', { 'test/a.mjs': original });
    const base = await repo.commit('add nested regression', { 'src/a.mjs': source(2),
      'test/a.mjs': original.replace('\n});', "\n  await t.test('own child', () => {});\n});") });
    const change = await repo.change(base);
    const final = await repo.commit('exact undo', { 'src/a.mjs': source(1), 'test/a.mjs': original });
    const older = [record('old'), record('outer', 'pass', { line: 4 }), record('old child', 'pass', { parents: ['outer'], line: 5 })];
    const child = record('own child', 'pass', { parents: ['outer'], line: 6 });
    const suite = { files: [file([...older, child])] };
    const baseline = baselineOf(suite, suite);
    const removed = await removedTests({ hub: repo.hub, base, final, change, baseline });
    expect(removed).toHaveLength(1);
    expect(compare({ files: [file(older)] }, baseline, removed).differences).toEqual([]);
    expect(compare({ files: [file(older.slice(0, 2))] }, baseline, removed).differences).toMatchObject([{ test: { name: 'old child' }, kind: 'missing' }]);
  });
});

test('Suite counts separate known red from new failures and omit notices from same', () => {
  const tests = [record('pass'), record('notice'), record('red', 'fail'), record('changed red', 'fail'), record('skip', 'skip')];
  const suite = { files: [file(tests)] };
  const final = { files: [file([...tests.slice(0, 3), record('changed red', 'fail', { errorName: 'TypeError' }), tests[4] ?? record(), record('new', 'fail')])], durationMs: 42 };
  expect(suiteNumbers(final, baselineOf(suite, suite), [difference(record('notice', 'fail'))])).toEqual({
    passed: 2, failed: 2, skipped: 1, knownRed: 1, same: 3, files: 1, durationMs: 42,
  });
});

const bRun = (): ReturnType<typeof file>[] => [file([record('old')])];
const aRun = (status: 'pass' | 'fail' | 'skip' = 'fail'): ReturnType<typeof file>[] =>
  [file([record('old'), record('own', status, { line: 4 })])];
type Options = Parameters<typeof runWitness>[0];
async function withWitness(action: (options: Options, repo: Repo, measure: Measurement) => Promise<void>): Promise<void> {
  await withChange(async (repo, change) => {
    const base = repo.head;
    const candidate = await repo.commit('undo the source', { 'src/a.mjs': source(1) });
    const final = await repo.commit('undo own tests', { 'test/a.mjs': oldTest });
    const passing = { files: aRun('pass') };
    await withMeasurement(repo, measure => action({ hub: repo.hub, base, candidate, final, change,
      root: join(repo.root, 'witness'), target, baseline: baselineOf(passing, passing) }, repo, measure));
  });
}

test('A notice red only once becomes unstable rather than a witness', async () => {
  await withWitness(async (options, repo, measure) => {
    const folders = vi.spyOn(repo.hub, 'folder');
    measure.mockResolvedValueOnce({ files: bRun() }).mockResolvedValueOnce({ files: aRun() })
      .mockResolvedValueOnce({ files: aRun('pass') });
    const result = await runWitness(options);
    expect(result.verdict).toBe('silent');
    expect(result.noticed).toEqual([]);
    expect(result.unstable.map(entry => entry.test.name)).toEqual(['own']);
    expect(measure).toHaveBeenCalledTimes(3);
    expect(measure.mock.calls[2]?.[0]).toMatchObject({ files: ['test/a.mjs'], concurrency: 1 });
    const runs = folders.mock.calls.filter(([, settings]) => settings.label === 'witness');
    const confirmation = folders.mock.calls.find(([, settings]) => settings.label === 'confirm-notice');
    expect(confirmation?.[0]).toBe(runs[1]?.[0]);
    expect(confirmation?.[0]).not.toBe(options.final);
    const paths = measure.mock.calls.map(([settings]) => typeof settings.folder === 'string' ? settings.folder : settings.folder.path);
    expect(new Set(paths).size).toBe(3);
  });
});

test('A notice that is red in both fresh runs remains an exact witness', async () => {
  await withWitness(async (options, _repo, measure) => {
    measure.mockResolvedValueOnce({ files: bRun() }).mockResolvedValueOnce({ files: aRun() })
      .mockResolvedValueOnce({ files: aRun() });
    const result = await runWitness(options);
    expect(result.verdict).toBe('exact');
    expect(result.noticed.map(entry => entry.test?.name)).toEqual(['own']);
    expect(result.unstable).toEqual([]);
  });
});

test('A notice that becomes a skip is unstable rather than red twice', async () => {
  await withWitness(async (options, _repo, measure) => {
    measure.mockResolvedValueOnce({ files: bRun() }).mockResolvedValueOnce({ files: aRun() })
      .mockResolvedValueOnce({ files: aRun('skip') });
    const result = await runWitness(options);
    expect(result.noticed).toEqual([]);
    expect(result.unstable.map(entry => entry.test.name)).toEqual(['own']);
  });
});

test('Check minutes include one full final-tree suite and its checks, not the partial witness suite', async () => {
  await withWitness(async (options, _repo, measure) => {
    measure.mockResolvedValueOnce({ files: bRun(), durationMs: 120_000 })
      .mockResolvedValueOnce({ files: aRun('pass'), durationMs: 600_000 });
    const result = await runWitness(options);
    expect(result.suite.durationMs).toBe(120_000);
    expect(result.checkMinutes).toBeGreaterThanOrEqual(2);
    expect(result.checkMinutes).toBeLessThan(10);
    expect(measure).toHaveBeenCalledTimes(2);
  });
});

test('No confirmation folder or extra suite is created when there is no notice', async () => {
  await withWitness(async (options, repo, measure) => {
    const folders = vi.spyOn(repo.hub, 'folder');
    measure.mockResolvedValueOnce({ files: bRun() }).mockResolvedValueOnce({ files: aRun('pass') });
    const result = await runWitness(options);
    expect(result.verdict).toBe('silent');
    expect(measure).toHaveBeenCalledTimes(2);
    expect(folders.mock.calls.some(([, settings]) => settings.label === 'confirm-notice')).toBe(false);
  });
});

test('Damage that passes on confirmation is unstable', async () => {
  await withChange(async repo => withMeasurement(repo, async measure => {
    const first = { files: [file([record('old')])] };
    const red = comparison([difference(record('old', 'fail'))]);
    measure.mockResolvedValueOnce(first);
    const result = await confirm({ folder: repo.working, target, baseline: baselineOf(first, first), comparison: red });
    expect(result.differences).toEqual([]);
    expect(result.ignored.map(entry => entry.test.name)).toEqual(['old']);
    expect(measure.mock.calls[0]?.[0]).toMatchObject({ files: ['test/a.mjs'], concurrency: 1 });
  }));
});

test('Skipping a known red test in A cannot create a witness against red B', async () => {
  await withChange(async (repo, change) => {
    const passing = { files: [file([record('old'), record('own', 'fail')])] };
    const baseline = baselineOf(passing, passing);
    const a = compare({ files: [file([record('old'), record('own', 'skip')])] }, baseline);
    const b = compare(passing, baseline);
    expect((await judge({ a, b, baseline, hub: repo.hub, base: repo.head, change })).noticed).toEqual([]);
  });
});

test('A crash in an unseen test is unclear, never an exact witness', async () => {
  await withChange(async (repo, change) => {
    const baseline = judgeBaseline();
    const a = compare({ files: [file([], { file: 'test/restored.mjs', state: 'crashed', running: record('unseen', 'unfinished') })] }, baseline);
    const result = await judge({ a, b: comparison(), baseline, hub: repo.hub, base: repo.head, change });
    expect(result.verdict).toBe('unclear');
    expect(result.noticed).toEqual([]);
  });
});

test('A skipped baseline test is not eligible to witness an undo', async () => {
  await withChange(async (repo, change) => {
    const suite = { files: [file([record('old'), record('own', 'skip')])] };
    const baseline = baselineOf(suite, suite);
    const a = compare({ files: [file([record('old'), record('own', 'fail')])] }, baseline);
    expect((await judge({ a, b: comparison(), baseline, hub: repo.hub, base: repo.head, change })).verdict).toBe('unclear');
  });
});

test('Notice confirmation must repeat the same error type', async () => {
  await withWitness(async (options, _repo, measure) => {
    measure.mockResolvedValueOnce({ files: bRun() }).mockResolvedValueOnce({ files: aRun() })
      .mockResolvedValueOnce({ files: [file([record('old'), record('own', 'fail', { line: 4, errorName: 'TypeError' })])] });
    const result = await runWitness(options);
    expect(result.verdict).toBe('unclear');
    expect(result.noticed).toEqual([]);
  });
});

test.each([false, true])('Damage confirmation retains failures newly seen on retry (changing again: %s)', async changing => {
  await withChange(async (repo, change) => withMeasurement(repo, async measure => {
    const suite = { files: [file([record('old'), record('own')])] };
    const baseline = baselineOf(suite, suite);
    const first = comparison([difference(record('old', 'fail'))]);
    const second = { files: [file([record('old'), record('own', 'fail')])] };
    measure.mockResolvedValueOnce(second).mockResolvedValueOnce(changing
      ? { files: [file([record('old', 'fail'), record('own')])] } : second);
    const b = await confirm({ folder: repo.working, target, baseline, comparison: first });
    expect(measure).toHaveBeenCalledTimes(2);
    if (changing) {
      expect(b.unclear).toEqual(['test/a.mjs']);
      expect((await judge({ a: comparison(), b, baseline, hub: repo.hub, base: repo.head, change })).verdict).toBe('unclear');
    } else expect(b.differences.map(entry => entry.test?.name)).toEqual(['own']);
  }));
});

test('A candidate and final differing in source are refused before measurement', async () => {
  await withWitness(async (options, repo, measure) => {
    const final = await repo.commit('different source', { 'src/a.mjs': source(3) });
    await expect(runWitness({ ...options, final })).rejects.toThrow(Verdict);
    expect(measure).not.toHaveBeenCalled();
  });
});

test('A is composed from final rather than candidate', async () => {
  await withWitness(async (options, repo, measure) => {
    const compose = vi.spyOn(repo.hub, 'compose');
    measure.mockResolvedValueOnce({ files: bRun() }).mockResolvedValueOnce({ files: aRun('pass') });
    await runWitness(options);
    expect(compose).toHaveBeenCalledWith(expect.objectContaining({ base: options.final }));
  });
});

test('A changed test helper forces A to run every test, not only changed test files', async () => {
  await withWitness(async (options, _repo, measure) => {
    const change = { ...options.change, files: { ...options.change.files, tests: [...options.change.files.tests, 'test/helpers.js'] } };
    measure.mockResolvedValueOnce({ files: bRun() }).mockResolvedValueOnce({ files: aRun('pass') });
    await runWitness({ ...options, change });
    expect(measure.mock.calls[1]?.[0].files).toBeUndefined();
  });
});

test.each(['hang', 'file'] as const)('A confirmed notice survives an unrelated A %s', async kind => {
  await withChange(async (repo, change) => {
    const extra = kind === 'hang' ? difference(record('later', 'unfinished', { failureType: 'testTimeoutFailure' }))
      : difference(undefined, { kind: 'file', key: null, test: null });
    const a = comparison([difference(), extra]);
    a.unclear = ['test/a.mjs'];
    const result = await judge({ hub: repo.hub, base: repo.head, change, baseline: judgeBaseline(), a, b: comparison() });
    expect(result.verdict).toBe('exact');
    expect(result.noticed.map(entry => entry.test?.name)).toEqual(['own']);
    const strictB = await judge({ hub: repo.hub, base: repo.head, change, baseline: judgeBaseline(), a, b: comparison([extra]) });
    expect(strictB.verdict).toBe('unclear');
  });
});

test('A file that crashes once in B and passes on retry is named as unclear', async () => {
  await withChange(async repo => withMeasurement(repo, async measure => {
    const suite = { files: [file([record('old')])] };
    measure.mockResolvedValueOnce(suite);
    const result = await confirm({ folder: repo.working, target, baseline: baselineOf(suite, suite),
      comparison: comparison([difference(undefined, { kind: 'file', key: null, test: null })]) });
    expect(result.differences).toEqual([]);
    expect(result.unclear).toEqual(['test/a.mjs']);
  }));
});

test('A new did-not-exit note in B is confirmed and names the damaged file', async () => {
  await withWitness(async (options, _repo, measure) => {
    const hanging = { files: [file([record('old')], { note: 'did not exit' })] };
    measure.mockResolvedValueOnce(hanging).mockResolvedValueOnce({ files: aRun('pass') }).mockResolvedValueOnce(hanging);
    const result = await runWitness(options);
    expect(result.verdict).toBe('unclear');
    expect(result.damage).toMatchObject([{ file: 'test/a.mjs', kind: 'file' }]);
    expect(measure).toHaveBeenCalledTimes(3);
  });
});

test('Run A uses today tests at their renamed path', async () => {
  await withChange(async (repo, change) => withMeasurement(repo, async measure => {
    const base = await repo.commit('rename tests', { 'test/a.mjs': null, 'test/renamed.mjs': oldTest + ownTest });
    const final = await repo.commit('undo source and own test', { 'src/a.mjs': source(1), 'test/renamed.mjs': oldTest });
    const atName = (status: 'pass' | 'fail') => file([record('old'), record('own', status, { line: 4 })], { file: 'test/renamed.mjs' });
    const passing = { files: [atName('pass')] };
    measure.mockResolvedValueOnce({ files: [file([record('old')], { file: 'test/renamed.mjs' })] })
      .mockResolvedValueOnce({ files: [atName('fail')] }).mockResolvedValueOnce({ files: [atName('fail')] });
    const compose = vi.spyOn(repo.hub, 'compose');
    const result = await runWitness({ hub: repo.hub, base, candidate: final, final, change,
      root: join(repo.root, 'witness'), target, baseline: baselineOf(passing, passing) });
    expect(result.verdict).toBe('exact');
    expect(measure.mock.calls[1]?.[0].files).toEqual(['test/renamed.mjs']);
    expect(compose.mock.calls[0]?.[0].take[0]?.paths).toContain('test/renamed.mjs');
  }));
});
