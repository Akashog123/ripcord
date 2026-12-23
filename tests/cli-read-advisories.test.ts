import { join } from 'node:path';
import { expect, it } from 'vitest';
import { runCli } from '../src/cli/commands.js';
import { createEvidence } from '../src/pipeline/tools.js';
import { closingEpoch } from '../src/pipeline/names.js';
import { json, payload } from '../src/pipeline/state.js';
import { readyFacts } from './fixtures/pipeline-data.js';
import { terminal, withStored } from './fixtures/cli-world.js';

it.each([
  ['crew', 'the commit does not say so; our crew matched it with the advisory', 'this change fixed a published flaw'],
  ['date', 'it reached main without a pull request, shortly before they were published', 'this looks like a security fix'],
] as const)('shows the report explanation for %s evidence in both show and find', async (flawFrom, detail, sentence) => {
  await withStored(async ({ repo, env, durable, name }) => {
    const ledger = durable.ledger;
    const original = ledger.requireItem(`stored/${name}`);
    const stored = payload(original);
    const change = { ...stored.change, flaw: 'GHSA-aaaa-bbbb-cccc', flawFrom };
    ledger.endShift('stored');
    ledger.startShift({ id: 'advisory-night', mode: 'live', baseCommit: repo.head, plannedEnd: new Date(Date.now() + 3600_000) });
    const item = ledger.addItem({ shift: 'advisory-night', name, title: original.title, payload: json({ ...stored, change }) });
    const evidence = createEvidence(join(repo.root, '.ripcord', 'evidence'));
    await durable.runSteps({ item: item.key, epoch: closingEpoch('brings_back'), steps: [{ id: 'facts', run: async () => ({
      path: await evidence.write(`advisory-night/${name}/facts.json`, { ...readyFacts(), change, flaw: change.flaw }),
    }) }] });
    ledger.closeItem(item.key, 'brings_back', `Do not undo: ${sentence}.`);
    for (const args of [['show', name], ['find', 'src/a.mjs:1']]) {
      const io = terminal();
      expect(await runCli(args, { cwd: repo.root, env, terminal: io.output })).toBe(0);
      const text = io.lines.join('\n');
      expect(text).toContain(`Known flaw: ${change.flaw} (${detail})`);
      expect(text).toContain(`Do not undo: ${sentence}`);
    }
  });
}, 90_000);
