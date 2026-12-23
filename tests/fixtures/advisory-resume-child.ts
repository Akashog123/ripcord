import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runShift } from '../../src/pipeline/shift.js';
import { advisory } from './advisories.js';
import { nightWorld } from './night-world.js';

const root = process.argv[2];
if (!root) throw new Error('Pass the stand-in world folder');
const killAt = process.argv[3];
const entries = [1, 2, 3, 4, 5].map(index => advisory(index));
const world = await nightWorld(root);
world.tools.github.securityAdvisories = () => Promise.resolve(entries);
world.tools.crew.matchAdvisory = async entry => {
  await appendFile(join(root, 'advisory-calls.txt'), entry.ghsa_id + '\n');
  await writeFile(join(root, `compared-${entry.ghsa_id}`), entry.ghsa_id, { flag: 'wx' });
  return { matches: [], unchecked: [] };
};
try {
  const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night', onEvent: event => {
    if (event.kind !== 'finished') return;
    const data = event.data;
    if (data === null || typeof data !== 'object' || Array.isArray(data)) return;
    const survey = killAt === 'survey' && data.epoch === 'survey' && data.step === 'advisories';
    const comparison = killAt === 'comparison' && data.step === advisory(3).ghsa_id;
    if (survey || comparison) process.kill(process.pid, 'SIGKILL');
  } });
  await writeFile(join(root, 'advisory-result.json'), JSON.stringify(result.items.map(item => item.outcome)));
} finally { await world.close(); }
process.exit(0);
