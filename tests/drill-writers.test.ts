import { expect, it, vi } from 'vitest';
import { runCli } from '../src/cli/commands.js';
import { terminal } from './fixtures/cli-world.js';
import { withDirectory } from './fixtures/repo.js';

vi.mock('../src/drill/fixture.js', async importOriginal => ({
  ...await importOriginal<typeof import('../src/drill/fixture.js')>(),
  buildFixture: vi.fn(() => Promise.resolve({})),
}));
vi.mock('../src/drill/tools.js', () => ({
  startSonar: vi.fn(() => Promise.resolve({ url: 'http://127.0.0.1', close: () => Promise.resolve() })),
  makeDrillTools: vi.fn(() => Promise.resolve({
    endProcessesUnder: () => Promise.resolve({ foreign: [123], survived: [] }),
    lessons: { close: () => Promise.resolve() },
  })),
}));
it('shows the actionable writers refusal instead of hiding it as an unexpected error', async () => {
  await withDirectory(async cwd => {
    const io = terminal();
    expect(await runCli(['drill'], { cwd, env: {}, terminal: io.output })).toBe(3);
    expect(io.lines.at(-1)).toBe('DRILL work folders still have writers; stop them and try again.');
  });
});
