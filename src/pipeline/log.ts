import { countText } from '../durable/count.js';
import { outcomeCount } from '../cli/presentation.js';
import { localTimestamp } from '../durable/time.js';
import type { DurableEvent, Shift } from '../durable/index.js';
import type { Baseline, Tools } from './tools.js';
import { logText, plainText } from './texts.js';

export { logWord } from '../durable/log-word.js';
export function logMessage(tools: Tools, event: Pick<DurableEvent, 'shift' | 'message'>): string {
  return logText(event.message).replaceAll(/\bc-[a-f\d]{10}\b/gu, name => {
    const item = tools.durable.ledger.items(event.shift).find(item => item.name === name);
    const payload = item?.payload;
    const change = payload !== null && typeof payload === 'object' && !Array.isArray(payload) ? payload.change : null;
    const pr = change !== null && typeof change === 'object' && !Array.isArray(change) ? change.pr : null;
    return typeof pr === 'number' ? `#${String(pr)}` : name.slice(2);
  });
}
export function logLine(tools: Tools, shift: string, word: string, message: string): void {
  const prefix = shift && tools.durable.ledger.requireShift(shift).mode === 'drill' ? 'DRILL ' : '';
  tools.log.append({ sequence: 0, time: tools.clock.now().toISOString(), shift, kind: word.toLowerCase(),
    level: word === 'WARN' ? 'WARN' : 'INFO', message: prefix + logMessage(tools, { shift, message }), data: null }, word);
}
export function shiftName(tools: Tools): string {
  const stem = localTimestamp(tools.clock.now()).slice(0, 16).replace('T', '-').replaceAll(':', '');
  const exists = tools.durable.ledger.database.prepare('SELECT 1 FROM shift WHERE id=?');
  let id = stem;
  let suffix = 1;
  while (exists.get(id)) { suffix++; id = `${stem}-${String(suffix)}`; }
  return id;
}
export function startLine(tools: Tools, shift: Shift): string {
  const end = localTimestamp(new Date(shift.plannedEnd)).slice(11, 16);
  return `Shift ${shift.id} on ${tools.target.repo} at ${shift.baseCommit.slice(0, 10)}. Planned end ${end}. ${countText(tools.config.workers, 'worker')}, spending limit $${tools.config.maxUsdBudget.toFixed(2)}.`;
}
const outcomeWords: Readonly<Record<string, string>> = {
  ready: 'READY', tangled: 'TANGLED', brings_back: 'FLAW', unwitnessed: 'NO TEST', gave_up: 'GAVE UP', not_checked: 'SKIPPED',
};
export function outcomeWord(outcome: string): string { return outcomeWords[outcome] ?? 'SKIPPED'; }
export function endLine(tools: Tools, shift: string, reason: string): string {
  const counts = new Map<string, number>();
  for (const item of tools.durable.ledger.items(shift).filter(item => /^c-[a-f\d]{10}$/u.test(item.name))) {
    if (item.outcome !== null) counts.set(item.outcome, (counts.get(item.outcome) ?? 0) + 1);
  }
  const totals = [...counts].map(([outcome, count]) => outcomeCount(outcome, count)).join(', ');
  return `${reason}.${totals ? ' ' + totals + '.' : ''} Report: runs/MORNING_REPORT.md`;
}
const excludedReasons: Readonly<Record<string, string>> = {
  title: 'by title', 'no-source': 'without source files', limit: 'over the limit',
  'no-tests': 'without tests', 'too-large': 'too large', 'branch-merge': 'branch merges',
  root: 'root commits', old: 'outside the date range', files: 'by file rules',
};
export function surveyLine(count: number, days: number, excluded: Record<string, number>): string {
  const reasons = Object.entries(excluded).filter(([, count]) => count > 0)
    .map(([reason, count]) => {
      if (reason === 'root') return countText(count, 'root commit');
      if (reason === 'branch-merge') return countText(count, 'branch merge');
      return `${String(count)} ${excludedReasons[reason] ?? plainText(reason)}`;
    });
  return `${countText(count, 'change')} from the last ${countText(days, 'day')}.${reasons.length ? ' Left out: ' + reasons.join(', ') + '.' : ''}`;
}
export function baselineLine(baseline: Baseline): string {
  const count = baseline.files.reduce((sum, file) => sum + file.tests.length, 0);
  const format = (value: number): string => value.toLocaleString('en-US');
  const checks = baseline.checks.map(check => `${plainText(check.name)} ${check.passed ? 'passes' : 'fails'}.`);
  return `${countText(count, 'test', 'tests', format)} in ${countText(baseline.files.length, 'file', 'files', format)} before we start. ${countText(baseline.knownRed.length, 'already fails', 'already fail')}, ${countText(baseline.unstable.length, 'is unstable', 'are unstable')}.${checks.length ? ' ' + checks.join(' ') : ''}`;
}
export function summary(tools: Tools, shift: string, kind: string, message: string): void {
  tools.durable.ledger.appendEvent({ shift, kind, level: 'INFO', message });
}
