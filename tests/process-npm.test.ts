import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { npmCommand } from '../src/process/npm.js';

const root = join(process.cwd(), '.ripcord', 'test-tmp', 'npm-layout');

describe('npmCommand', () => {
  it('finds npm in the Windows Node layout and runs it with Node, not npm.cmd', () => {
    const execPath = join(root, 'node.exe');
    const cli = join(root, 'node_modules', 'npm', 'bin', 'npm-cli.js');
    const args = ['run', 'test', '--', 'literal & argument'] as const;
    const result = npmCommand(args, { execPath, isFile: (path) => path === cli });
    expect(result).toEqual({ command: execPath, args: [cli, ...args] });
    expect(result.args).not.toBe(args);
  });

  it('finds npm in the POSIX prefix/lib layout', () => {
    const execPath = join(root, 'bin', 'node');
    const cli = join(root, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
    expect(npmCommand(['--version'], { execPath, isFile: (path) => path === cli }))
      .toEqual({ command: execPath, args: [cli, '--version'] });
  });

  it('finds the distribution share/nodejs layout', () => {
    const execPath = join(root, 'bin', 'node');
    const cli = join(root, 'share', 'nodejs', 'npm', 'bin', 'npm-cli.js');
    expect(npmCommand([], { execPath, isFile: (path) => path === cli }).args).toEqual([cli]);
  });

  it('prefers the CLI directly alongside Node', () => {
    const exists = vi.fn<(path: string) => boolean>(() => true);
    const result = npmCommand([], { execPath: join(root, 'node'), isFile: exists });
    expect(result.args).toEqual([join(root, 'node_modules', 'npm', 'bin', 'npm-cli.js')]);
    expect(exists).toHaveBeenCalledTimes(1);
  });

  it('gives a clear error when no layout contains a CLI', () => {
    expect(() => npmCommand([], { execPath: join(root, 'node'), isFile: () => false }))
      .toThrow(/Cannot find npm-cli\.js.*Install npm/);
  });

  it('defaults to the current Node executable', () => {
    const result = npmCommand(['run', 'lint'], { isFile: () => true });
    expect(result.command).toBe(process.execPath);
  });
});
