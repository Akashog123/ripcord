import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { Config } from '../config.js';
import { findProgram } from '../process/programs.js';
import { runProcess } from '../process/run-process.js';
import { environment } from '../tirion/runner.js';
import { outputRedactor } from './terminal.js';

export interface ProbeResult { level: 'ok' | 'note' | 'problem'; message: string }
const unchecked: ProbeResult = { level: 'note', message: 'Tirion sign-in was not checked' };
const away: ProbeResult = { level: 'note', message: 'Tirion provider is unavailable; the night will wait for it.' };
const signedOut: ProbeResult = { level: 'problem', message: 'Tirion is not signed in. Run tirion auth login, or name the variable of its key in TIRION_ENV_PASS.' };
const report = z.object({ data: z.object({ checks: z.array(z.object({ name: z.string(), status: z.string(), detail: z.string().optional() })) }) });
export function probeResult(text: string): ProbeResult {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return unchecked; }
  const parsed = report.safeParse(value);
  if (!parsed.success) return unchecked;
  const probes = parsed.data.data.checks.filter(check => check.name.startsWith('probe:'));
  if (!probes.length) return unchecked;
  if (probes.some(check => check.status === 'fail' && /\b(?:401|403)\b/u.test(check.detail ?? '')
    || check.status === 'warn' && /skipping/iu.test(check.detail ?? ''))) return signedOut;
  return probes.every(check => check.status === 'ok') ? { level: 'ok', message: 'Tirion sign-in' } : away;
}
export async function tirionProbe(cwd: string, source: NodeJS.ProcessEnv, config: Config, runner = runProcess): Promise<ProbeResult> {
  const root = join(cwd, '.ripcord');
  await mkdir(root, { recursive: true });
  const folder = await mkdtemp(join(root, 'doctor-'));
  try {
    const env = environment(source), redact = outputRedactor(source, true);
    const result = await runner({ command: findProgram(config.tirionBin, env), args: ['doctor', '--probe', '--json'],
      cwd: folder, env, timeoutMs: 60_000, redact });
    if (result.spawnError) throw new Error('Tirion could not start; check TIRION_BIN and PATH.');
    if (result.timedOut || result.aborted || result.lingering || result.truncated) return away;
    return probeResult(result.stdout);
  } finally { await rm(folder, { recursive: true, force: true }); }
}
