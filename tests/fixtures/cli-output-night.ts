import { fileURLToPath } from 'node:url';
import { startSupervisor } from '../../src/cli/supervisor.js';
import { locations } from '../../src/cli/paths.js';
import { createTerminal } from '../../src/cli/terminal.js';

const root = process.argv[2];
if (!root) throw new Error('Fixture directory missing');
process.argv = [...process.argv.slice(0, 2), 'start', '--help'];
await import('../../src/index.js');
process.stderr.write('reader ready\n');
process.exitCode = await startSupervisor({ paths: locations(root, process.env), env: process.env, terminal: createTerminal(process.env) }, {
  entry: fileURLToPath(new URL('./cli-output-crew.ts', import.meta.url)),
  prefix: ['--import', new URL('./durable-loader.ts', import.meta.url).href],
  waits: [0], preflight: () => Promise.resolve(true), readShift: () => null,
});
