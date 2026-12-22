import type { Shift } from '../durable/index.js';
import type { Tools } from './tools.js';
import { logMessage } from './log.js';

function completedEpoch(records: Awaited<ReturnType<Tools['durable']['journal']['list']>>, expected?: readonly string[]): boolean {
  return Boolean(expected && records.some(record => expected.every(id => records.some(row => row.epochId === record.epochId
    && row.stepId === id && row.status === 'succeeded'))));
}
function registerRetries(epochs: Record<string, readonly string[]>, name: string,
  records: Awaited<ReturnType<Tools['durable']['journal']['list']>>): void {
  if (name.startsWith('survey-')) epochs[name] = epochs.survey ?? [];
  for (const row of records) if (/^canary-\d+$/u.test(row.epochId)) epochs[row.epochId] = epochs.canary ?? [];
}
export async function resumeLog(tools: Tools, shift: Shift): Promise<void> {
  const epochs: Record<string, readonly string[]> = {
    probe: ['revert', 'witness'], close: ['pull', 'facts'], survey: ['fetch', 'list', 'baseline', 'enqueue'],
    canary: ['commit', 'publish', 'gate', 'close'], rank: ['rank'],
  };
  for (const outcome of ['ready', 'not_checked', 'gave_up', 'brings_back', 'unwitnessed', 'tangled']) epochs[`close-${outcome}`] = ['pull', 'facts'];
  for (let attempt = 1; attempt <= tools.config.maxAttemptsPerChange; attempt++) {
    epochs[`write-${String(attempt)}`] = ['plan', 'rewrite', 'tests'];
    epochs[`prove-${String(attempt)}`] = ['trace', 'suite', 'inspect', 'publish', 'sonar'];
  }
  for (const item of tools.durable.ledger.openItems(shift.id)) {
    if (item.name.startsWith('c-')) continue;
    const records = await tools.durable.journal.list({ taskId: item.key });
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
  await log.resume({ ...tools.durable, shift: shift.id, maxAttempts: tools.config.maxAttemptsPerChange, maxStarts: 5, epochs });
}
