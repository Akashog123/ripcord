import { closingEpoch } from './names.js';
import { advisoryOrder } from './advisory-order.js';
import type { Shift, WorkItem } from '../durable/index.js';
import type { ResumeSequence } from '../durable/shift-log.js';
import type { PublishedAdvisory } from '../github/github.js';
import type { Tools } from './tools.js';
import { logMessage } from './log.js';
import { recordedAttempts, value } from './state.js';

function completedEpoch(records: Awaited<ReturnType<Tools['durable']['journal']['list']>>, expected?: readonly string[]): boolean {
  return Boolean(expected && records.some(record => expected.every(id => records.some(row => row.epochId === record.epochId
    && row.stepId === id && row.status === 'succeeded'))));
}
function registerRetries(epochs: Record<string, readonly string[]>, name: string,
  records: Awaited<ReturnType<Tools['durable']['journal']['list']>>): void {
  if (name.startsWith('survey-')) epochs[name] = epochs.survey ?? [];
  for (const row of records) if (/^canary-\d+$/u.test(row.epochId)) epochs[row.epochId] = epochs.canary ?? [];
}

export function recordShiftStart(tools: Tools, shift: Shift): void {
  if (tools.durable.ledger.events(0, { shift: shift.id, kind: 'shift-started', last: true }).length) return;
  tools.durable.ledger.appendEvent({ shift: shift.id, level: 'INFO', kind: 'shift-started', message: 'Night settings recorded.',
    data: { repo: tools.target.repo, budgetMicros: Math.floor(tools.config.maxUsdBudget * 1_000_000), utcOffsetMinutes: -tools.clock.now().getTimezoneOffset() } });
}

export function recordResume(tools: Tools, shift: Shift): void {
  const ledger = tools.durable.ledger;
  const events = ledger.events().filter(event => event.shift === shift.id);
  const items = ledger.openItems(shift.id).map(item => {
    const last = events.findLast(event => event.item === item.key && event.kind === 'started');
    const data = last?.data;
    const step = data !== null && typeof data === 'object' && !Array.isArray(data) && typeof data.step === 'string' ? data.step : null;
    return { item: item.key, step };
  });
  ledger.appendEvent({ shift: shift.id, level: 'INFO', kind: 'resumed', message: 'Resuming the interrupted shift.', data: { items } });
}

function advisorySequence(tools: Tools, item: WorkItem): ResumeSequence {
  const { advisories } = value<{ advisories: PublishedAdvisory[] }>(item.payload);
  const epochs: Record<string, readonly string[]> = {};
  for (const advisory of advisoryOrder(tools, item, advisories)) epochs[`advisory-${advisory.ghsa_id}`] = [advisory.ghsa_id];
  return { epochs, unit: `${advisories.length === 1 ? 'advisory' : 'advisories'} finished` };
}

export async function resumeLog(tools: Tools, shift: Shift): Promise<void> {
  const sequences: Record<string, ResumeSequence> = {};
  const epochs: Record<string, readonly string[]> = {
    probe: ['revert', 'witness'], survey: ['fetch', 'list', 'advisories', 'baseline', 'enqueue'],
    canary: ['commit', 'publish', 'gate', 'close'], rank: ['rank'], close: ['pull', 'facts'],
  };
  for (const outcome of ['ready', 'not_checked', 'gave_up', 'brings_back', 'unwitnessed', 'tangled']) epochs[closingEpoch(outcome)] = ['pull', 'facts'];
  for (let attempt = 1; attempt <= tools.config.maxAttemptsPerChange; attempt++) {
    epochs[`write-${String(attempt)}`] = ['plan', 'rewrite', 'tests'];
    epochs[`prove-${String(attempt)}`] = ['trace', 'suite', 'inspect', 'publish', 'sonar'];
  }
  for (const item of tools.durable.ledger.openItems(shift.id)) {
    const records = await tools.durable.journal.list({ taskId: item.key });
    for (const attempt of recordedAttempts(records)) {
      epochs[`write-${String(attempt)}`] = ['plan', 'rewrite', 'tests'];
      epochs[`prove-${String(attempt)}`] = ['trace', 'suite', 'inspect', 'publish', 'sonar'];
    }
    if (item.name.startsWith('advisories-')) { sequences[item.key] = advisorySequence(tools, item); continue; }
    if (item.name.startsWith('c-')) continue;
    registerRetries(epochs, item.name, records);
    const expected = epochs[item.name.startsWith('rank-') ? 'rank' : item.name];
    if (completedEpoch(records, expected)) {
      tools.durable.ledger.closeItem(item.key, 'not_checked', 'Internal work completed.');
    }
  }
  const log = new Proxy(tools.log, { get(target, key, receiver) {
    if (key === 'append') return (event: Parameters<Tools['log']['append']>[0], word?: string) => {
      target.append({ ...event, message: logMessage(tools, event) }, word);
    };
    const member: unknown = Reflect.get(target, key, receiver);
    return member;
  } });
  await log.resume({ ...tools.durable, shift: shift.id, maxAttempts: tools.config.maxAttemptsPerChange, maxStarts: 5, epochs, sequences });
}
