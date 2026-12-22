import { afterEach, expect, it, vi } from 'vitest';
import { undoStored } from '../src/cli/live-undo.js';
import { locations } from '../src/cli/paths.js';
import { undoCard } from '../src/cli/undo.js';
import { storedCard } from '../src/cli/read.js';
import { openLedger } from '../src/cli/stored.js';
import { Workspace } from '../src/target/workspace.js';
import { createEvidence } from '../src/pipeline/tools.js';
import { loadTarget } from '../src/target/target.js';
import { baselineOf } from '../src/rehearse/baseline.js';
import { runSuite } from '../src/rehearse/suite.js';
import { runChecks } from '../src/rehearse/checks.js';
import { removedTests } from '../src/rehearse/witness.js';
import { makeCard, emptyNight } from './fixtures/report-night.js';
import { file, record } from './fixtures/results.js';
import { terminal } from './fixtures/cli-world.js';

vi.mock('../src/cli/undo.js', async original => ({ ...await original<typeof import('../src/cli/undo.js')>(), undoCard: vi.fn() }));
vi.mock('../src/cli/read.js', () => ({ storedCard: vi.fn() }));
vi.mock('../src/cli/stored.js', () => ({ openLedger: vi.fn() }));
vi.mock('../src/target/workspace.js', () => ({ Workspace: { open: vi.fn() } }));
vi.mock('../src/pipeline/tools.js', () => ({ createEvidence: vi.fn() }));
vi.mock('../src/target/target.js', async original => ({ ...await original<typeof import('../src/target/target.js')>(), loadTarget: vi.fn() }));
vi.mock('../src/durable/instance-lock.js', async original => ({ ...await original<typeof import('../src/durable/instance-lock.js')>(), acquireInstanceLock: () => ({ assertHeld() {}, [Symbol.dispose]() {} }) }));
vi.mock('../src/rehearse/suite.js', () => ({ runSuite: vi.fn() }));
vi.mock('../src/rehearse/checks.js', async original => ({ ...await original<typeof import('../src/rehearse/checks.js')>(), runChecks: vi.fn() }));
vi.mock('../src/rehearse/witness.js', () => ({ removedTests: vi.fn() }));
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
  vi.mocked(undoCard).mockImplementation((card, _base, _branch, _yes, services) => services.checkMerge(card, 'c'.repeat(40)));
  const io = terminal();
  const run = () => undoStored(locations('.', {}), {}, card.name, true, io.output);
  return { run, close, io, card };
}

it('accepts the same stored recount on a moved-main merge, but not an unrelated missing test', async () => {
  const { run, card } = setup();
  await expect(run()).resolves.toBeUndefined();
  card.recounted = [];
  await expect(run()).rejects.toThrow('97 errors');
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
