import type { Results } from '../../src/durable/index.js';
import { keptName } from '../../src/pipeline/names.js';
import { json } from '../../src/pipeline/state.js';
import type { Steps } from '../../src/pipeline/steps.js';
import type { AttemptContext } from '../../src/pipeline/tools.js';
import { exactWitness } from './pipeline-data.js';

export function testedCommit(input: Results): string {
  const tests = input.tests;
  if (!tests || typeof tests !== 'object' || Array.isArray(tests) || typeof tests.commit !== 'string') throw new Error('Missing final');
  return tests.commit;
}

export async function publishingItem(context: AttemptContext) {
  const { tools, item, change, base, baseline } = context;
  const path = await tools.evidence.write(`${item.shift}/survey/baseline.json`, baseline);
  tools.durable.ledger.updateItem(item.key, { payload: json({ change, base, baseline: path }) });
  return tools.durable.ledger.requireItem(item.key);
}

export function publishingSteps(input: Results, proveSteps: Steps['proveSteps']): Steps {
  const final = testedCommit(input);
  return {
    probeSteps: context => [{ id: 'revert', run: () => json({ state: 'conflict', commit: null, documents: [],
      conflicts: { source: context.change.files.source, tests: [], other: [] } }) }],
    writeSteps: (context, attempt) => Object.entries(input).map(([id, result]) => ({ id, run: async () => {
      if (id === 'tests') await context.tools.hub.keep(keptName(context.shift.id, context.change.commit, 'final', attempt), final);
      return result;
    } })),
    proveSteps: (context, attempt, written) => [{ id: 'suite', run: () => json(exactWitness()) },
      ...proveSteps(context, attempt, written)],
  };
}
