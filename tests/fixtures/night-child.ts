import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runShift } from '../../src/pipeline/shift.js';
import { nightWorld } from './night-world.js';

const root = process.argv[2];
if (!root) throw new Error('Pass the stand-in world folder');
const killAt = Number(process.argv[3] ?? '0');
let finished = 0;
const world = await nightWorld(root, { scenarios: ['ready', 'unwitnessed', 'tangled', 'brings_back', 'gave_up', 'not_checked'], controls: [1] });
try {
  const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night', onEvent: event => {
    if (event.kind === 'finished') finished += 1;
    if (killAt > 0 && finished === killAt) process.kill(process.pid, 'SIGKILL');
  } });
  await writeFile(join(root, 'result.json'), JSON.stringify(result.items.map(item => ({ name: item.name, outcome: item.outcome, reason: item.reason, priority: item.priority }))));
} finally { await world.close(); }
// Do not include background-handle shutdown in the crash-test deadline.
process.exit(0);
