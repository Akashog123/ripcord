import type { DurableEvent } from './ledger.js';
import { untouchedOutcome } from './untouched.js';

const words: Readonly<Record<string, string>> = {
  'survey-complete': 'SURVEY', 'baseline-complete': 'BASE', 'canary-result': 'CANARY',
  'probe-summary': 'PROBE', 'probe-progress': 'PROBE', 'money-wait': 'WAIT', take: 'TAKE', ranking: 'RANK', heartbeat: 'ALIVE', idle: 'IDLE',
  'shift-end': 'END', 'shift-start': 'START', 'shift-resume': 'RESUME',
};
export const stepWords: Readonly<Record<string, string>> = {
  revert: 'GIT', witness: 'TESTS', plan: 'BRIEF', rewrite: 'TIRION', tests: 'TESTS', trace: 'TRACE',
  suite: 'SUITE', inspect: 'INSPECT', publish: 'PR', sonar: 'SONAR',
};
function eventWord(event: DurableEvent): string | undefined {
  const data = event.data;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return undefined;
  if (typeof data.word === 'string') return data.word;
  if (event.kind === 'step-result' && typeof data.step === 'string' && typeof data.ok === 'boolean') {
    return data.ok ? stepWords[data.step] ?? 'GIT' : 'FAILED';
  }
  return undefined;
}
export function logWord(event: DurableEvent, fallback?: string): string | undefined {
  if (untouchedOutcome(event)) return undefined;
  if (['started', 'finished', 'skipped', 'adopted', 'verdict', 'unavailable', 'crashed', 'poisoned', 'crew-call-refused'].includes(event.kind)) return undefined;
  if (event.level !== 'INFO') return event.level;
  return eventWord(event) ?? words[event.kind] ?? fallback;
}
