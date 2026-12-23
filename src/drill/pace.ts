import { setTimeout as delay } from 'node:timers/promises';
import type { Step } from '../durable/index.js';
import type { Durable } from '../pipeline/tools.js';

function paced(steps: readonly Step[]): Step[] {
  return steps.map(step => ({ ...step, async run(prior, signal) {
    await delay(100, undefined, signal === undefined ? {} : { signal });
    return step.run(prior, signal);
  } }));
}
export function pacedDurable(durable: Durable): Durable {
  return { ...durable,
    runSteps: input => durable.runSteps({ ...input, steps: paced(input.steps) }),
    runAttempts: input => durable.runAttempts({ ...input,
      write: (attempt, feedback) => paced(input.write(attempt, feedback)),
      prove: (attempt, written) => paced(input.prove(attempt, written)),
    }),
  };
}
