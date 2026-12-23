import { expect, it, vi } from 'vitest';
import { runCli } from '../src/cli/commands.js';
import { locations } from '../src/cli/paths.js';
import { findProgram } from '../src/process/programs.js';
import { terminal } from './fixtures/cli-world.js';

vi.mock('../src/cli/paths.js', () => ({ locations: vi.fn() }));

it.each(['git', 'ps', 'powershell'])('prints the missing %s diagnostic with exit code 1 for every command', async name => {
  vi.mocked(locations).mockImplementation(() => {
    findProgram(name, {});
    throw new Error('Expected the program lookup to fail');
  });
  for (const args of [['drill'], ['doctor'], ['start'], ['night'], ['status'], ['report'],
    ['show', 'c-0123456789'], ['find', 'src/a.mjs:1'], ['undo', 'c-0123456789', '--yes']]) {
    const io = terminal();
    expect(await runCli(args, { env: {}, terminal: io.output })).toBe(1);
    const prefix = args[0] === 'drill' ? 'DRILL ' : '';
    expect(io.lines).toEqual([`${prefix}${name} was not found in PATH`]);
  }
});
