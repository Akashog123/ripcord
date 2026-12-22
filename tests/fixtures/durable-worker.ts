import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { acquireInstanceLock, openDurable, runAttempts, Verdict, type Json, type Results, type Step } from '../../src/durable/index.js';
import { createRedactor } from '../../src/redact.js';

const redact = createRedactor([]);
const folder = process.argv[2];
if (!folder) throw new Error('Missing fixture folder');
const lock = acquireInstanceLock(join(folder, 'instance.sqlite'));
const mode = process.argv[3];
if (mode === 'lock') {
  process.send?.({ kind: 'locked' });
  await new Promise<void>(resolve => { process.once('disconnect', resolve); });
  lock.release();
} else {
  await work(folder);
  lock.release();
}
if (process.connected) process.disconnect();

async function work(directory: string): Promise<void> {
  const core = await openDurable({ lock, file: join(directory, 'state.db'), outcomes: ['ready'], redact });
  if (!core.ledger.database.prepare('SELECT id FROM shift WHERE id=?').get('night')) {
    core.ledger.startShift({ id: 'night', mode: 'live', baseCommit: 'base', plannedEnd: '2030-01-01T08:00:00Z' });
  }
  const item = core.ledger.addItem({ shift: 'night', name: 'change', title: 'Change', payload: null });
  const checkpoint = async (epoch: string, step: string, point: string): Promise<void> => {
    const key = `${epoch}/${step}/${point}`;
    if (mode === key) {
      process.on('message', () => undefined);
      process.send?.({ kind: 'checkpoint', key });
      await new Promise<void>(() => undefined);
    }
  };
  const journal = {
    get: (key: string) => core.journal.get(key),
    list: (filter?: Parameters<typeof core.journal.list>[0]) => core.journal.list(filter),
    save: async (record: Parameters<typeof core.journal.save>[0]) => {
      const saved = await core.journal.save(record);
      await checkpoint(record.epochId, record.stepId, record.status === 'started' ? 'before' : 'returned');
      return saved;
    },
  };
  const makeSteps = (epoch: string, ids: readonly string[], feedback: Json | undefined): Step[] => ids.map(id => {
    const file = join(directory, `${epoch}-${id}.json`);
    const result = (): Json => {
      if (epoch.startsWith('prove-') && id === 'inspect' && epoch !== 'prove-3') throw new Verdict({ rejected: epoch });
      return { commit: `${epoch}-${id}` };
    };
    return {
      id,
      reconcile: () => existsSync(file) ? result() : undefined,
      run: async (prior: Results): Promise<Json> => {
        await checkpoint(epoch, id, 'inside');
        appendFileSync(join(directory, 'effects.log'), `${epoch}/${id}\n`);
        writeFileSync(file, JSON.stringify({ feedback: feedback ?? null, prior }));
        await checkpoint(epoch, id, 'effect');
        return result();
      },
    };
  });
  try {
    const outcome = await runAttempts({ ...core, item: item.key, max: 3, journal,
      write: (n, feedback) => makeSteps(`write-${String(n)}`, ['plan', 'rewrite', 'tests'], feedback),
      prove: n => makeSteps(`prove-${String(n)}`, ['trace', 'inspect'], undefined),
    });
    core.ledger.closeItem(item.key, 'ready', outcome.status);
    const effects = readFileSync(join(directory, 'effects.log'), 'utf8').trim().split('\n');
    const feedback = [1, 2, 3].map(n => JSON.parse(readFileSync(join(directory, `write-${String(n)}-plan.json`), 'utf8')) as Json);
    const summary = { outcome, effects, feedback };
    writeFileSync(join(directory, 'summary.json'), JSON.stringify(summary));
    process.send?.({ kind: 'done', summary });
  } finally { await core.close(); }
}
