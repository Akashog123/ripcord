#!/usr/bin/env node
import { loadEnvironment, runCli } from './cli/commands.js';
import { createTerminal, outputRedactor, terminalText } from './cli/terminal.js';
import { installWarnings } from './cli/warnings.js';
import { nightLog } from './cli/night-log.js';
import { locations } from './cli/paths.js';

const terminal = createTerminal(process.env);
let warningLog: ReturnType<typeof nightLog> | undefined;
installWarnings(message => {
  if (process.argv[2] !== 'start' && process.argv[2] !== 'night') {
    process.stderr.write(terminalText(outputRedactor(process.env)(message)) + '\n');
    return;
  }
  warningLog ??= nightLog(locations(process.cwd(), process.env), process.env, createTerminal(process.env));
  warningLog.append({
    sequence: 0, time: new Date().toISOString(), shift: '-', level: 'WARN', kind: 'warning', message, data: null,
  });
});
let environmentReady = false;
try {
  loadEnvironment(process.cwd());
  environmentReady = true;
} catch {
  terminal.write('The environment file could not be loaded; fix .env or remove it, then try again.');
  process.exitCode = 1;
}
if (environmentReady) {
  try { process.exitCode = await runCli(process.argv.slice(2)); }
  catch (error) {
    const output = createTerminal(process.env);
    output.write('The crew process could not finish; inspect runs/night-shift.log before starting again.');
    if (process.env.RIPCORD_DEBUG === '1' && error instanceof Error) output.write(error.stack ?? error.message);
    process.exitCode = 1;
  }
}
if (process.connected) process.disconnect();
