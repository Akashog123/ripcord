import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { nightLog } from '../../src/cli/night-log.js';
import { locations } from '../../src/cli/paths.js';
import { createTerminal } from '../../src/cli/terminal.js';

const marker = join(process.cwd(), 'crashed');
const second = existsSync(marker);
if (second) process.send?.({ type: 'ended', code: 3 });
process.argv = [...process.argv.slice(0, 2), 'night', '--help'];
await import('../../src/index.js');
writeFileSync(marker, 'started');
const log = nightLog(locations(process.cwd(), process.env), process.env, createTerminal(process.env));
for (let index = 0; index < 20; index++) {
  await delay(10);
  log.append({ sequence: index, time: new Date().toISOString(), shift: 'pipe', level: 'INFO', kind: 'fixture',
    data: null, message: `crew ${second ? 'second' : 'first'} line ${String(index)}` });
  process.stderr.write('still working\n');
}
process.exitCode = second ? 3 : 7;
if (process.connected) process.disconnect();
