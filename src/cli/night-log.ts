import { join } from 'node:path';
import { ShiftLog } from '../durable/shift-log.js';
import type { Locations } from './paths.js';
import { localTime, outcomeNames, stepNames } from './presentation.js';
import { outputRedactor, type Terminal } from './terminal.js';

export function presentLog(text: string): string {
  return text.replace(/^\d{4}-\d{2}-\d{2}T\S+/u, time => localTime(time))
    .replaceAll(/\b[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\b/giu, 'this night')
    .replaceAll(/\b(?:survey|probe|write-\d+|prove-\d+|close)\/([\w-]+)\b/gu, (_, step: string) => stepNames[step] ?? step.replaceAll('-', ' '))
    .replaceAll(/\b(?:ready|unwitnessed|tangled|brings_back|gave_up|not_checked)\b/gu, outcome => outcomeNames[outcome]?.singular ?? outcome);
}
export function nightLog(paths: Locations, env: NodeJS.ProcessEnv, terminal: Terminal): ShiftLog {
  return new ShiftLog(join(paths.cwd, 'runs', 'night-shift.log'), outputRedactor(env), { screen: line => { terminal.write(line); }, present: presentLog });
}
