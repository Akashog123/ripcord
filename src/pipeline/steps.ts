import type { Results, Step } from '../durable/index.js';
import { probe } from './probe.js';
import { write } from './write.js';
import { prove } from './prove.js';
import type { AttemptContext, PipelineContext } from './tools.js';

export interface Steps {
  probeSteps: (context: PipelineContext) => Step[];
  writeSteps: (context: AttemptContext, attempt: number) => Step[];
  proveSteps: (context: PipelineContext, attempt: number, written: Results) => Step[];
}
export const probeSteps = probe;
export const writeSteps: Steps['writeSteps'] = context => write(context);
export const proveSteps: Steps['proveSteps'] = (context, attempt, written) =>
  prove({ ...context, attempt, feedback: undefined }, written);
