import { findProgram } from '../process/programs.js';
import { baseEnv, runProcess } from '../process/run-process.js';
import { outputRedactor } from './terminal.js';
import { Unavailable } from '../durable/errors.js';

export async function program(command: string, args: readonly string[], cwd: string, source: NodeJS.ProcessEnv): Promise<string> {
  const env = baseEnv(source);
  const redact = outputRedactor(source, true);
  const result = await runProcess({ command: findProgram(command, env), args, cwd, env, redact, timeoutMs: 30_000 });
  if (result.timedOut) throw new Unavailable('The program reached its time limit');
  if (result.exitCode !== 0 || result.spawnError || result.aborted || result.lingering || result.truncated) throw new Error(redact(result.stderr || result.spawnError?.message || 'Program did not finish'));
  return redact(result.stdout);
}
