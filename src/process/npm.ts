import { statSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface NpmCommandDependencies {
  readonly execPath?: string;
  readonly isFile?: (path: string) => boolean;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      return false;
    }
    throw error;
  }
}

export function npmCommand(
  args: readonly string[],
  deps: NpmCommandDependencies = {},
): { command: string; args: string[] } {
  const command = deps.execPath ?? process.execPath;
  const bin = dirname(command);
  const candidates = [
    join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(bin, '..', 'share', 'nodejs', 'npm', 'bin', 'npm-cli.js'),
  ];
  const cli = candidates.find(path => (deps.isFile ?? isFile)(path));
  if (!cli) throw new Error('Cannot find npm-cli.js next to Node. Install npm alongside Node.');
  return { command, args: [cli, ...args] };
}
