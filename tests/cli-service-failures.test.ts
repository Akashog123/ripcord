import { expect, it, vi } from 'vitest';
import { runCli } from '../src/cli/commands.js';
import { undoStored } from '../src/cli/live-undo.js';
import { Unavailable } from '../src/durable/errors.js';
import { CommandError } from '../src/cli/terminal.js';
import { terminal } from './fixtures/cli-world.js';

vi.mock('../src/cli/live-undo.js', () => ({ undoStored: vi.fn() }));
it.each([new Unavailable('GitHub is away'), new Error('SonarQube HTTP 503'), new Error('fetch failed'), new Error('connection reset secret-token')])('gives an incident-specific retry message before any merge: %s', async error => {
  vi.mocked(undoStored).mockRejectedValue(error);
  const io = terminal();
  expect(await runCli(['undo', 'c-0123456789', '--yes'], { env: { GH_TOKEN: 'secret-token' }, terminal: io.output })).toBe(3);
  expect(io.lines.at(-1)).toContain('. Nothing was merged by this command; try again when the service answers.');
  expect(io.lines.join('\n')).not.toMatch(/stored files|configuration|secret-token/u);
});
it('preserves an uncertain merge warning instead of claiming nothing was merged', async () => {
  vi.mocked(undoStored).mockRejectedValue(new CommandError('Nothing is known to be merged: GitHub unavailable. Run the same command again to check GitHub.'));
  const io = terminal();
  expect(await runCli(['undo', 'c-0123456789'], { env: {}, terminal: io.output })).toBe(1);
  expect(io.lines).toEqual(['Nothing is known to be merged: GitHub unavailable. Run the same command again to check GitHub.']);
});
it('still reports local stored-file failures as local failures', async () => {
  vi.mocked(undoStored).mockRejectedValue(new Error('Invalid JSON'));
  const io = terminal();
  expect(await runCli(['undo', 'c-0123456789'], { env: {}, terminal: io.output })).toBe(1);
  expect(io.lines.join('\n')).toContain('stored files and configuration');
});
it('marks every unexpected drill diagnostic including debug lines', async () => {
  const io = terminal();
  expect(await runCli(['drill'], { cwd: 'runs', env: { RIPCORD_DEBUG: '1' }, terminal: io.output })).toBe(1);
  expect(io.lines).toContain('DRILL The command could not finish; check the stored files and configuration, then try again.');
  expect(io.lines.every(line => line.startsWith('DRILL'))).toBe(true);
});
