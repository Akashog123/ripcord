import { afterEach, expect, it, vi } from 'vitest';
import { undoStored } from '../src/cli/live-undo.js';
import { locations } from '../src/cli/paths.js';
import { undoCard } from '../src/cli/undo.js';
import { createGitHub } from '../src/github/github.js';
import { storedCard } from '../src/cli/read.js';
import { openLedger } from '../src/cli/stored.js';
import { Workspace } from '../src/target/workspace.js';
import { createEvidence } from '../src/pipeline/tools.js';
import { loadTarget } from '../src/target/target.js';
import { baselineOf } from '../src/rehearse/baseline.js';
import { runSuite } from '../src/rehearse/suite.js';
import { runChecks } from '../src/rehearse/checks.js';
import { removedTests, unwrappedBaseline } from '../src/rehearse/witness.js';
import { makeCard, emptyNight } from './fixtures/report-night.js';
import { file, record } from './fixtures/results.js';
import { terminal } from './fixtures/cli-world.js';
import { advisory } from './fixtures/advisories.js';
import { target } from './fixtures/repo.js';

vi.mock('../src/cli/undo.js', async original => ({ ...await original<typeof import('../src/cli/undo.js')>(), undoCard: vi.fn() }));
vi.mock('../src/cli/read.js', () => ({ storedCard: vi.fn() }));
vi.mock('../src/cli/stored.js', () => ({ openLedger: vi.fn() }));
vi.mock('../src/target/workspace.js', () => ({ Workspace: { open: vi.fn() } }));
vi.mock('../src/pipeline/tools.js', () => ({ createEvidence: vi.fn() }));
vi.mock('../src/target/target.js', async original => ({ ...await original<typeof import('../src/target/target.js')>(), loadTarget: vi.fn() }));
vi.mock('../src/durable/instance-lock.js', async original => ({ ...await original<typeof import('../src/durable/instance-lock.js')>(), acquireInstanceLock: () => ({ assertHeld() {}, [Symbol.dispose]() {} }) }));
vi.mock('../src/rehearse/suite.js', () => ({ runSuite: vi.fn() }));
vi.mock('../src/rehearse/checks.js', async original => ({ ...await original<typeof import('../src/rehearse/checks.js')>(), runChecks: vi.fn() }));
vi.mock('../src/rehearse/witness.js', () => ({ removedTests: vi.fn(), unwrappedBaseline: vi.fn() }));
vi.mock('../src/github/github.js', () => ({ createGitHub: vi.fn(() => ({})) }));
vi.mock('../src/sonar/client.js', () => ({ createSonarClient: vi.fn(() => ({})) }));
afterEach(() => vi.resetAllMocks());

function setup() {
  const baseline = baselineOf({ files: [file([record('97 errors')])] }, { files: [file([record('97 errors')])] });
  const card = makeCard(1, 'ready', { final: 'b'.repeat(40), recounted: [{ file: 'test/a.mjs', line: 3, old: '97 errors', new: '96 errors' }] });
  const folder = { git: { run: vi.fn(() => Promise.resolve('')) } };
  const close = vi.fn(() => Promise.resolve({ removed: true }));
  vi.spyOn(Workspace, 'open').mockResolvedValue({ hub: { git: folder.git, folder: () => Promise.resolve(folder), close }, prepare: () => Promise.resolve({ root: 'root', nodeModules: 'deps' }) } as unknown as Workspace);
  vi.mocked(storedCard).mockResolvedValue({ facts: emptyNight(), card });
  vi.mocked(openLedger).mockReturnValue({ items: () => [{ name: card.name, payload: { baseline: 'baseline' } }], [Symbol.dispose]() {} } as unknown as ReturnType<typeof openLedger>);
  vi.mocked(createEvidence).mockReturnValue({ read: () => Promise.resolve(baseline), write: vi.fn() } as unknown as ReturnType<typeof createEvidence>);
  vi.mocked(loadTarget).mockReturnValue({ repo: 'test/repo', sonarProject: 'test', baseBranch: 'main', checks: [] } as unknown as ReturnType<typeof loadTarget>);
  vi.mocked(runSuite).mockImplementation(options => Promise.resolve(options.baseline
    ? { files: [file([record('96 errors')])] } : { files: baseline.files }));
  vi.mocked(runChecks).mockResolvedValue([]);
  vi.mocked(removedTests).mockResolvedValue([]);
  vi.mocked(unwrappedBaseline).mockImplementation(({ baseline }) => Promise.resolve(baseline));
  vi.mocked(undoCard).mockImplementation((card, _base, _branch, _yes, services) => services.checkMerge(card, 'c'.repeat(40)));
  const io = terminal();
  const run = () => undoStored(locations('.', {}), {}, card.name, true, io.output);
  return { run, close, io, card };
}

it('passes the selected night facts to undo and prints its security-fix caution', async () => {
  const { run, card, io } = setup();
  const fix = makeCard(2, 'brings_back', { flaw: 'GHSA-5jx6-q7gq-p2vm' });
  card.trace = { left: 0, added: [], sameAsGit: false, dropped: [{ ...fix, lines: 1 }] };
  const facts = { ...emptyNight(), canary: { result: 'rejected' as const, pull: null, conditions: [] }, cards: [card, fix] };
  vi.mocked(storedCard).mockResolvedValue({ facts, card });
  vi.mocked(undoCard).mockResolvedValue();
  await run();
  expect(vi.mocked(undoCard).mock.lastCall?.[7]).toEqual({ ...facts, pendingCards: [] });
  expect(io.lines.join('\n')).toContain('Look at this first: it changes 1 line of the security fix #7382 (GHSA-5jx6-q7gq-p2vm). Check that the protection is still there.');
});

it('passes a pending security-fix card to undo after an interrupted night', async () => {
  const { run, card, io } = setup();
  const fix = makeCard(2, 'brings_back', { flaw: 'GHSA-5jx6-q7gq-p2vm' });
  card.trace = { left: 0, added: [], sameAsGit: false, dropped: [{ ...fix, lines: 1 }] };
  const facts = { ...emptyNight(), ended: null,
    canary: { result: 'rejected' as const, pull: null, conditions: [] }, cards: [card], pendingCards: [fix] };
  vi.mocked(storedCard).mockResolvedValue({ facts, card });
  vi.mocked(undoCard).mockResolvedValue();
  await run();
  expect(vi.mocked(undoCard).mock.lastCall?.[7]).toEqual(facts);
  expect(io.lines.join('\n')).toContain('security fix #7382 (GHSA-5jx6-q7gq-p2vm)');
});

it('reads the configured advisory source and the selected shift history during undo', async () => {
  const { run } = setup();
  const read = vi.fn(() => Promise.resolve([advisory()]));
  vi.mocked(createGitHub).mockReturnValue({ securityAdvisories: read } as unknown as ReturnType<typeof createGitHub>);
  vi.mocked(loadTarget).mockReturnValue({ ...target, advisoriesFrom: 'upstream/security' });
  const requireShift = vi.fn(() => ({ started: '2030-01-01T00:00:00Z' }));
  const events = vi.fn((_after: number, filter: { kind?: string }) => [{ data: filter.kind === 'advisories-known'
    ? { ids: [advisory().ghsa_id] } : { id: advisory(2).ghsa_id } }]);
  vi.mocked(openLedger).mockReturnValue({ requireShift, events, [Symbol.dispose]() {} } as unknown as ReturnType<typeof openLedger>);
  vi.mocked(undoCard).mockImplementation(async (_card, _base, _branch, _yes, services) => {
    expect(services.advisoryHistory()).toEqual({ ids: [advisory().ghsa_id], unchecked: [advisory(2).ghsa_id], started: '2030-01-01T00:00:00Z' });
    expect(await services.publishedAdvisories()).toEqual([advisory()]);
  });
  await run();
  expect(read).toHaveBeenCalledWith('upstream/security');
  expect(requireShift).toHaveBeenCalledWith(emptyNight().shift);
});

it('accepts the same stored recount on a moved-main merge, but not an unrelated missing test', async () => {
  const { run, card } = setup();
  await expect(run()).resolves.toBeUndefined();
  card.recounted = [];
  await expect(run()).rejects.toThrow('97 errors');
});
it('compares moved-main tests with suite aliases and still refuses a skipped test', async () => {
  const { run, card } = setup();
  card.recounted = [];
  vi.mocked(unwrappedBaseline).mockImplementation(({ baseline }) => Promise.resolve({ ...baseline,
    files: baseline.files.map(file => ({ ...file, tests: file.tests.map(test => ({ ...test, name: '96 errors', path: '96 errors' })) })) }));
  await expect(run()).resolves.toBeUndefined();
  expect(vi.mocked(removedTests).mock.lastCall?.[0].baseline.files[0]?.tests[0]?.name).toBe('96 errors');
  vi.mocked(runSuite).mockImplementation(options => Promise.resolve({ files: [file([
    options.baseline ? record('96 errors', 'skip') : record('97 errors'),
  ])] }));
  await expect(run()).rejects.toThrow('96 errors');
});
it.each([false, true])('warns about a retained merge folder without replacing the check result: failure=%s', async failed => {
  const { run, close, io } = setup();
  close.mockResolvedValue({ removed: false });
  if (failed) vi.mocked(runSuite).mockImplementation(options => options.baseline
    ? Promise.reject(new Error('The real suite failure')) : Promise.resolve({ files: [file([record('97 errors')])] }));
  if (failed) {
    await expect(run()).rejects.toThrow(/The real suite failure[^\n]*\nCould not remove the merge folder/u);
  } else {
    await expect(run()).resolves.toBeUndefined();
    expect(io.lines.join(' ')).toContain('Could not remove the merge folder');
  }
});
it('also reports a thrown cleanup error without refusing a successful check', async () => {
  const { run, close, io } = setup();
  close.mockResolvedValueOnce({ removed: true }).mockResolvedValueOnce({ removed: true }).mockRejectedValue(new Error('busy'));
  await expect(run()).resolves.toBeUndefined();
  expect(io.lines.join(' ')).toContain('Could not remove the merge folder');
});
