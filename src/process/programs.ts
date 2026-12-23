import { accessSync, constants, statSync } from 'node:fs';
import { basename, delimiter, extname, isAbsolute, join, resolve } from 'node:path';

export class ProgramNotFound extends Error {
  constructor(name: string) {
    super(isAbsolute(name) ? `${basename(name)} was not found at its configured path` : `${name} was not found in PATH`);
    this.name = 'ProgramNotFound';
  }
}

export function findProgram(name: string, env: NodeJS.ProcessEnv): string {
  const get = (key: string): string | undefined => Object.entries(env).find(([entry]) => entry.toUpperCase() === key)?.[1];
  const extensions = process.platform === 'win32' && !extname(name)
    ? (get('PATHEXT') ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [''];
  const dirs = isAbsolute(name) ? [''] : (get('PATH') ?? '').split(delimiter).filter(dir => isAbsolute(dir.replaceAll('"', '')));
  for (const dir of dirs) {
    for (const extension of extensions) {
      const candidate = resolve(join(dir.replaceAll('"', ''), name + extension));
      if (executable(candidate)) return candidate;
    }
  }
  throw new ProgramNotFound(name);
}

function executable(path: string): boolean {
  try {
    accessSync(path, process.platform === 'win32' ? constants.F_OK : constants.X_OK);
    return statSync(path).isFile();
  } catch (error) {
    if (error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR', 'EACCES'].includes(String(error.code))) return false;
    throw error;
  }
}
