import { expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { preflight } from '../src/cli/night-checks.js';
import { commandEnvironment, startSupervisor } from '../src/cli/supervisor.js';
import { locations } from '../src/cli/paths.js';
import { terminal } from './fixtures/cli-world.js';
import { withDirectory } from './fixtures/repo.js';

vi.mock('../src/cli/night-checks.js', () => ({ preflight: vi.fn(() => Promise.resolve(false)) }));

it.each([
  { budget: '5', limit: '110', expected: 110 },
  { budget: '110', limit: '5', expected: 5 },
  { budget: '5', limit: undefined, expected: 5 },
])('checks the same command budget that the night loads: %j', async ({ budget, limit, expected }) => {
  await withDirectory(async cwd => {
    vi.mocked(preflight).mockClear();
    const env = { MAX_USD_BUDGET: budget, SHIFT_DURATION_HOURS: '8' };
    const context = { env, paths: locations(cwd, env), terminal: terminal().output, hours: '2',
      ...(limit === undefined ? {} : { limit }) };
    expect(await startSupervisor(context, { readShift: () => null, readUnreported: () => null })).toBe(1);
    const checked = vi.mocked(preflight).mock.calls[0]?.[1];
    expect(checked).toEqual(commandEnvironment(context));
    const config = loadConfig(commandEnvironment(context), cwd);
    expect(config.maxUsdBudget).toBe(expected);
    expect(config.shiftDurationHours).toBe(2);
    expect(checked?.MAX_USD_BUDGET).toBe(String(expected));
    expect(env).toEqual({ MAX_USD_BUDGET: budget, SHIFT_DURATION_HOURS: '8' });
  });
});
