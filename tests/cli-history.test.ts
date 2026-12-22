import { expect, it } from 'vitest';
import { runCli } from '../src/cli/commands.js';
import { storedCard } from '../src/cli/read.js';
import { locations } from '../src/cli/paths.js';
import { localDate } from '../src/cli/presentation.js';
import { json } from '../src/pipeline/state.js';
import { terminal, withStored } from './fixtures/cli-world.js';

it('finds older live cards by every accepted identity, ignores newer drills and blames against the latest live base offline', async () => {
  await withStored(async ({ repo, durable, name, env }) => {
    const ledger = durable.ledger, old = ledger.requireShift('stored');
    ledger.endShift(old.id);
    const newer = ledger.startShift({ id: 'newer', mode: 'live', baseCommit: repo.head, plannedEnd: new Date(Date.now() + 3_600_000) });
    ledger.endShift(newer.id);
    const drill = ledger.startShift({ id: 'latest-drill', mode: 'drill', baseCommit: repo.head, plannedEnd: new Date(Date.now() + 3_600_000) });
    const original = ledger.items(old.id).find(item => item.name === name);
    if (!original) throw new Error('Missing older card');
    ledger.addItem({ shift: drill.id, name, title: 'Do not search the drill', payload: original.payload });
    const paths = locations(repo.root, env), io = terminal();
    const first = await storedCard(paths, name, io.output);
    expect(first.facts.shift).toBe(old.id);
    expect(io.lines).toEqual([`From the night of ${localDate(old.started)}.`]);
    for (const query of [first.card.commit.slice(0, 7), first.card.name]) {
      expect((await storedCard(paths, query, terminal().output)).facts.shift).toBe(old.id);
    }
    if (first.card.pr !== null) {
      for (const query of [String(first.card.pr), '#' + String(first.card.pr)]) expect((await storedCard(paths, query, terminal().output)).facts.shift).toBe(old.id);
    }
    expect(await runCli(['show', name], { cwd: repo.root, env, terminal: io.output })).toBe(0);
    expect(await runCli(['find', './src/a.mjs:1'], { cwd: repo.root, env, terminal: io.output })).toBe(0);
    expect(io.lines.join('\n')).toContain('export const value = 1;');
    expect(io.lines.join('\n')).not.toContain('Do not search the drill');
    ledger.addItem({ shift: newer.id, name, title: 'Latest live copy', payload: json(original.payload) });
    expect((await storedCard(paths, name, terminal().output)).facts.shift).toBe(newer.id);
  });
}, 90_000);
