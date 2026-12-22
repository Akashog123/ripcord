import { join } from 'node:path';
import { acquireInstanceLock, openDurable } from '../../src/durable/index.js';
import { createEvidence } from '../../src/pipeline/tools.js';
import { closingEpoch } from '../../src/pipeline/names.js';
import { json } from '../../src/pipeline/state.js';
import { outcomes } from '../../src/cli/stored.js';
import type { Terminal } from '../../src/cli/terminal.js';
import { withRepo, type Repo } from './repo.js';
import { readyFacts } from './pipeline-data.js';

export function terminal(answers: string[] = [], interactive = false) {
  const lines: string[] = [], prompts: string[] = [];
  const output: Terminal = { interactive, write: text => { lines.push(text); },
    question: prompt => { prompts.push(prompt); return Promise.resolve(answers.shift() ?? ''); } };
  return { output, lines, prompts };
}
export async function withStored(action: (input: { repo: Repo; env: NodeJS.ProcessEnv; durable: Awaited<ReturnType<typeof openDurable>>; name: string }) => Promise<void>): Promise<void> {
  await withRepo(async repo => {
    const state = join(repo.root, '.ripcord');
    using lock = acquireInstanceLock(join(state, 'instance.lock'));
    const durable = await openDurable({ lock, file: join(state, 'state.db'), outcomes });
    try {
      const shift = durable.ledger.startShift({ id: 'stored', mode: 'live', baseCommit: repo.head, plannedEnd: new Date(Date.now() + 3600_000) });
      const canary = durable.ledger.addItem({ shift: shift.id, name: 'canary', title: 'SonarQube canary', payload: null });
      await durable.runSteps({ item: canary.key, epoch: 'canary', steps: [{ id: 'gate', run: () => ({ result: 'rejected', gate: { status: 'ERROR', conditions: [], newLines: 1 } }) }] });
      const evidence = createEvidence(join(state, 'evidence'));
      const change = await repo.change();
      const facts = { ...readyFacts(), change };
      const baseline = await evidence.write('stored/survey/baseline.json', { files: [], checks: [], knownRed: [], unstable: [], excluded: [], redChecks: [] });
      const item = durable.ledger.addItem({ shift: shift.id, name: change.name, title: change.title, payload: json({ change, base: repo.head, baseline }) });
      await durable.runSteps({ item: item.key, epoch: closingEpoch('ready'), steps: [{ id: 'facts', run: async () => ({ path: await evidence.write(`stored/${change.name}/facts.json`, facts) }) }] });
      durable.ledger.closeItem(item.key, 'ready', 'Stored fixture');
      await action({ repo, durable, name: change.name, env: { TARGET_REPO_PATH: repo.root, PATH: '' } });
    } finally { await durable.close(); }
  });
}
