import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync } from 'node:fs';

const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error('A child command is required');
const child = spawn(command, args, { env: process.env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let finalSeen = false;
/** @param {string} line */
function isResult(line) {
  try {
    /** @type {unknown} */
    const data = JSON.parse(line);
    return data !== null && typeof data === 'object' && ('type' in data && typeof data.type === 'string' && ['completed', 'run_outcome'].includes(data.type));
  } catch { return false; }
}
/** @param {import('node:stream').Readable} input @param {string} stream */
function forward(input, stream) {
  createInterface({ input }).on('line', line => {
    finalSeen ||= stream === 'stdout' && isResult(line);
    process.stdout.write(`${JSON.stringify({ stream, line })}\n`);
  });
}
forward(child.stdout, 'stdout');
forward(child.stderr, 'stderr');
child.on('spawn', () => { process.stdout.write(`${JSON.stringify({ stream: 'control', event: 'spawn' })}\n`); });
child.on('error', error => {
  process.stdout.write(`${JSON.stringify({ stream: 'stderr', line: error.message })}\n`);
  process.exitCode = 1;
});
child.on('exit', () => { process.stdout.write(`${JSON.stringify({ stream: 'control', event: 'exit' })}\n`); });
child.on('close', code => {
  process.exitCode = code ?? 1;
  const index = args.indexOf('--result-file');
  const path = index >= 0 ? args[index + 1] : undefined;
  // A clean exit without a final result is not completion. Let the watchdog clean up its descendants.
  if (code === 0 && !finalSeen && !(path && existsSync(path))) setInterval(() => undefined, 1000);
});
