import { SqliteOmegaDurableTaskJournalStore, type OmegaDurableTaskJournalStore } from '@future-agi/omega-core';
import { join } from 'node:path';
import { Ledger, type LedgerOptions } from './ledger.js';
import type { InstanceLock } from './instance-lock.js';
import { runSteps, sleep, type RunStepsOptions, type Sleep } from './steps.js';
import { runAttempts, type AttemptsOptions } from './attempts.js';

export * from './errors.js';
export * from './instance-lock.js';
export * from './ledger.js';
export * from './steps.js';
export * from './attempts.js';
export * from './lessons.js';
export * from './shift-log.js';
export type { Json, Results } from './json.js';

export interface OpenDurableOptions extends LedgerOptions { lock: InstanceLock; file?: string; sleep?: Sleep }

export async function openDurable(options: OpenDurableOptions) {
  options.lock.assertHeld();
  const file = options.file ?? join('.ripcord', 'state.db');
  const ledger = new Ledger(file, options);
  let store: SqliteOmegaDurableTaskJournalStore;
  try { store = await SqliteOmegaDurableTaskJournalStore.open(file); }
  catch (error) { ledger.close(); throw error; }
  const check = (): void => { options.lock.assertHeld(); ledger.assertOutsideTransaction(); };
  const journal: OmegaDurableTaskJournalStore = {
    get: key => { check(); return store.get(key); },
    list: filter => { check(); return store.list(filter); },
    save: record => { check(); return store.save(record); },
  };
  const services = { ledger, journal, lock: options.lock };
  const running = new Set<Promise<unknown>>();
  let closing = false;
  function track<T>(item: string, operation: () => Promise<T>): Promise<T> {
    if (closing) return Promise.reject(new Error('Durable core is closing'));
    check();
    const release = ledger.holdItem(item);
    const promise = Promise.resolve().then(operation).finally(release);
    running.add(promise);
    void promise.then(() => running.delete(promise), () => running.delete(promise));
    return promise;
  }
  return {
    ...services,
    runSteps: (input: Omit<RunStepsOptions, keyof typeof services>) =>
      track(input.item, () => runSteps({ ...services, sleep: options.sleep ?? sleep, ...input })),
    runAttempts: (input: Omit<AttemptsOptions, keyof typeof services>) =>
      track(input.item, () => runAttempts({ ...services, sleep: options.sleep ?? sleep, ...input })),
    close: async (): Promise<void> => {
      if (closing) throw new Error('Durable core is already closing');
      closing = true;
      await Promise.allSettled([...running]);
      store.close();
      ledger.close();
    },
  };
}
