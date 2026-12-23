import type { ItemFacts, Tools } from './tools.js';

function completedTimes(tools: Tools, item: string): Map<string, string> {
  const finished = new Map<string, string>();
  for (const event of tools.durable.ledger.events(0, { item, kind: 'finished' })) {
    const data = event.data;
    if (data && typeof data === 'object' && !Array.isArray(data)
      && typeof data.epoch === 'string' && typeof data.step === 'string') finished.set(`${data.epoch}/${data.step}`, event.time);
  }
  return finished;
}

export async function account(tools: Tools, item: string, facts: ItemFacts): Promise<void> {
  const rows = await tools.durable.journal.list({ taskId: item });
  const measured = new Set<string>();
  const attempts = new Map<number, number>();
  let seconds = 0;
  const add = (attempt: number, elapsed: number): void => {
    seconds += elapsed; attempts.set(attempt, (attempts.get(attempt) ?? 0) + elapsed);
  };
  for (const event of tools.durable.ledger.events(0, { item, kind: 'step-result' })) {
    const data = event.data;
    if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.seconds !== 'number'
      || typeof data.attempt !== 'number' || typeof data.step !== 'string') continue;
    const phase = ['plan', 'rewrite', 'tests'].includes(data.step) ? 'write' : 'prove';
    const epoch = data.attempt === 0 ? 'probe' : `${phase}-${String(data.attempt)}`;
    measured.add(`${epoch}/${data.step}`);
    add(data.attempt, data.seconds);
  }
  const finished = completedTimes(tools, item);
  for (const row of rows) {
    if (row.status !== 'succeeded' || measured.has(`${row.epochId}/${row.stepId}`)) continue;
    const started = tools.durable.ledger.stepStarted(item, row.epochId, row.stepId);
    const ended = finished.get(`${row.epochId}/${row.stepId}`) ?? row.updatedAt;
    if (started) add(Number(/^(?:write|prove)-(\d+)$/u.exec(row.epochId)?.[1] ?? 0), Math.max(0, Date.parse(ended) - Date.parse(started)) / 1000);
  }
  facts.minutes = seconds / 60;
  facts.micros = tools.durable.ledger.itemMicros(item);
  for (const attempt of facts.attempts) attempt.minutes = (attempts.get(attempt.number) ?? 0) / 60;
  facts.checkMinutes = facts.witness?.checkMinutes ?? null;
}
