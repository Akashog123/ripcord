import { afterEach, expect, it, vi } from 'vitest';
import { runNight } from '../src/cli/night.js';
import { locations } from '../src/cli/paths.js';
import { terminal } from './fixtures/cli-world.js';
import { withDirectory } from './fixtures/repo.js';

const mocks = vi.hoisted(() => ({ run: vi.fn(), report: vi.fn(), previous: vi.fn(), query: vi.fn() }));
vi.mock('../src/pipeline/shift.js', async original => ({ ...await original<typeof import('../src/pipeline/shift.js')>(), runShift: mocks.run }));
vi.mock('../src/cli/night-report.js', () => ({ nightReporter: () => mocks.report }));
vi.mock('../src/durable/index.js', async original => ({ ...await original<typeof import('../src/durable/index.js')>(),
  acquireInstanceLock: () => ({ release: () => undefined }),
  openDurable: () => Promise.resolve({ ledger: { openShift: mocks.previous, events: () => [], database: { prepare: mocks.query } }, close: () => Promise.resolve() }),
}));
vi.mock('../src/pipeline/tools.js', () => ({ createTools: () => Promise.resolve({ lessons: { close: () => Promise.resolve() } }) }));
vi.mock('../src/process/programs.js', () => ({ findProgram: () => process.execPath }));
vi.mock('../src/target/target.js', async original => ({ ...await original<typeof import('../src/target/target.js')>(), loadTarget: () => ({}) }));
afterEach(() => { vi.resetAllMocks(); });

it.each([false, true])('starts without querying old missing reports and uses the exact end, resumed: %s', async resumed => {
  await withDirectory(async cwd => {
    const until = new Date(Date.now() + 3_600_000).toISOString();
    const stored = new Date(Date.now() + 1_800_000).toISOString();
    mocks.previous.mockReturnValue(resumed ? { id: 'stored', plannedEnd: stored } : null);
    mocks.query.mockImplementation(() => { throw new Error('Old report cannot be read'); });
    mocks.run.mockResolvedValue({ shift: {}, stopped: 'ended' });
    const io = terminal();
    expect(await runNight({ paths: locations(cwd, {}), env: {}, terminal: io.output, until })).toBe(0);
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.run).toHaveBeenCalledWith(expect.objectContaining({ plannedEnd: resumed ? stored : until }));
    expect(mocks.report).toHaveBeenCalledOnce();
  });
});
