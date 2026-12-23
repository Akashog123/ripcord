import { join } from 'node:path';
import { expect, it } from 'vitest';
import { Ledger } from '../src/durable/ledger.js';
import { loadConfig } from '../src/config.js';
import { recordProgramStart, restoredBudget } from '../src/cli/night-start.js';
import { withDirectory } from './fixtures/repo.js';
const versions = { ripcord: '1.2.3-recorded', node: '24.12.0', commit: 'b'.repeat(40), omega: { '@future-agi/omega-core': '1.0.1' } };

it('restores the first stored limit for both an automatic restart and a later start, ignoring changed defaults and flags', async () => {
  await withDirectory(async root => {
    const file = join(root, 'state.db');
    {
      using ledger = new Ledger(file, { outcomes: [] });
      ledger.startShift({ id: 'night', mode: 'live', baseCommit: 'a'.repeat(40), plannedEnd: new Date(Date.now() + 3_600_000) });
      await recordProgramStart(ledger, { shift: 'night', traceFile: 'first.json', budgetMicros: 2_000_000, versions }, () => {
        expect(ledger.events().find(event => event.kind === 'program-start')?.data).toMatchObject({ budgetMicros: 2_000_000, versions });
        return Promise.resolve();
      });
      await recordProgramStart(ledger, { shift: 'night', traceFile: 'second.json', budgetMicros: 99_000_000, versions: { ...versions, commit: null } }, () => Promise.resolve());
      expect(restoredBudget(loadConfig({}, root), ledger, 'night').maxUsdBudget).toBe(2);
    }
    using reopened = new Ledger(file, { outcomes: [] });
    expect(reopened.events().filter(event => event.kind === 'program-start').map(event => event.data)).toMatchObject([
      { versions }, { versions: { ...versions, commit: null } },
    ]);
    expect(restoredBudget(loadConfig({ MAX_USD_BUDGET: '55' }, root), reopened, 'night').maxUsdBudget).toBe(2);
    expect(restoredBudget(loadConfig({ MAX_USD_BUDGET: '55' }, root), reopened, 'new').maxUsdBudget).toBe(55);
  });
});
