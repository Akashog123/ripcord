import type { Tools } from './tools.js';

export async function terminalEpoch(tools: Tools, item: string, epoch: string): Promise<boolean> {
  const rows = await tools.durable.journal.list({ taskId: item, epochId: epoch });
  if (rows.some(row => row.status === 'failed')) return true;
  const poisoned = tools.durable.ledger.events(0, { item, kind: 'poisoned' }).some(event => {
    const data = event.data;
    return data !== null && typeof data === 'object' && !Array.isArray(data) && data.epoch === epoch;
  });
  return poisoned || rows.some(row => row.status !== 'succeeded'
    && tools.durable.ledger.startsOf(item, epoch, row.stepId) >= 5);
}
export async function surveyEpoch(tools: Tools, shift: string, prefix = 'survey'): Promise<string> {
  const number = (name: string): number => Number(name.slice(`${prefix}-retry-`.length)) || 0;
  const names = tools.durable.ledger.items(shift).map(item => item.name)
    .filter(name => name === prefix || name.startsWith(`${prefix}-retry-`));
  const last = names.toSorted((a, b) => number(a) - number(b)).at(-1) ?? prefix;
  return await terminalEpoch(tools, `${shift}/${last}`, last) ? `${prefix}-retry-${String(number(last) + 1)}` : last;
}
export function initialSurvey(epoch: string): boolean { return /^survey(?:-retry-\d+)?$/u.test(epoch); }
export async function canaryEpoch(tools: Tools, item: string): Promise<string> {
  const rows = await tools.durable.journal.list({ taskId: item });
  const names = rows.map(row => row.epochId).filter(name => /^canary(?:-\d+)?$/u.test(name));
  const number = (name: string): number => Number(name.replace('canary-', '')) || 0;
  const last = names.toSorted((a, b) => number(a) - number(b)).at(-1) ?? 'canary';
  return await terminalEpoch(tools, item, last) ? `canary-${String(number(last) + 1)}` : last;
}
