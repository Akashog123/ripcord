import { startSupervisor } from '../../src/cli/supervisor.js';
import { locations } from '../../src/cli/paths.js';
import { createTerminal } from '../../src/cli/terminal.js';
import { fileURLToPath } from 'node:url';

const root = process.argv[2];
if (!root) throw new Error('Fixture directory missing');
process.on('message', (message: unknown) => {
  if (message !== null && typeof message === 'object' && 'type' in message && message.type === 'stop') process.emit('SIGINT');
});
const code = await startSupervisor({ paths: locations(root, process.env), env: process.env,
  terminal: createTerminal(process.env), hours: '1', limit: '5' }, {
  entry: fileURLToPath(new URL('./supervisor-child.ts', import.meta.url)),
  prefix: ['--disable-warning=ExperimentalWarning', '--import', new URL('./durable-loader.ts', import.meta.url).href],
  waits: [0, 0, 0, 0, 0],
  preflight: () => Promise.resolve(true),
});
process.exitCode = code;
process.disconnect();
