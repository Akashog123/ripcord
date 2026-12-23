import { parseArgs } from 'node:util';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { version } from '../version.js';
import { ProgramNotFound } from '../process/programs.js';
import { locations, type Locations } from './paths.js';
import { CommandError, createTerminal, type Terminal } from './terminal.js';

interface Context { paths: Locations; env: NodeJS.ProcessEnv; terminal: Terminal; args: string[]; yes: boolean; shift?: string; hours?: string; limit?: string; until?: string; fresh?: boolean; killAt?: string }
interface Command { description: string; example: string; argument: boolean; flags: readonly string[]; run(context: Context): Promise<unknown> }
const commands: Record<string, Command> = {
  start: { description: 'Start or resume the overnight crew.', example: 'npx ripcord start --hours 6 --limit 15', argument: false, flags: ['hours', 'limit'],
    async run(context) { const { startSupervisor } = await import('./supervisor.js'); return startSupervisor(context); } },
  night: { description: '', example: 'npx ripcord start', argument: false, flags: ['hours', 'limit', 'shift', 'until'],
    async run(context) { const { runNight } = await import('./night.js'); return runNight(context); } },
  drill: { description: 'Try it offline: kill it, start it again.', example: 'npx ripcord drill [--fresh] [--kill-at N]', argument: false, flags: ['fresh', 'kill-at'],
    async run({ paths, terminal, fresh, killAt }) {
      const { runDrill } = await import('../drill/run.js');
      return runDrill({ cwd: paths.cwd, terminal, ...(fresh === undefined ? {} : { fresh }), ...(killAt === undefined ? {} : { killAt: /^\d+$/u.test(killAt) ? Number(killAt) : Number.NaN }) });
    } },
  status: { description: 'Read the latest ledger status.', example: 'npx ripcord status', argument: false, flags: [],
    async run({ paths, terminal }) {
      const { showStatus } = await import('./status.js');
      showStatus(paths, terminal);
    } },
  report: { description: 'Write both reports from stored facts.', example: 'npx ripcord report --shift shift-id', argument: false, flags: ['shift'],
    async run({ paths, terminal, shift }) { const { reportStored } = await import('./read.js'); await reportStored(paths, terminal, shift); } },
  show: { description: 'Read one change card.', example: 'npx ripcord show c-0123456789', argument: true, flags: [],
    async run({ paths, terminal, args }) {
      const { storedCard } = await import('./read.js');
      const { renderCard } = await import('../report/index.js');
      const { facts, card } = await storedCard(paths, args[0] ?? '', terminal);
      terminal.write(renderCard(card, facts));
    } },
  find: { description: 'Find the change that wrote a line.', example: 'npx ripcord find src/index.ts:12', argument: true, flags: [],
    async run({ paths, terminal, args }) {
      const { findLine, readFacts } = await import('./read.js');
      await findLine(paths, await readFacts(paths), args[0] ?? '', terminal);
    } },
  undo: { description: 'Check and confirm a stored rollback.', example: 'npx ripcord undo c-0123456789', argument: true, flags: ['yes'],
    async run({ paths, env, terminal, args, yes }) { const { undoStored } = await import('./live-undo.js'); await undoStored(paths, env, args[0] ?? '', yes, terminal); } },
  doctor: { description: 'Check this computer and configured services.', example: 'npx ripcord doctor', argument: false, flags: [],
    async run({ paths, env, terminal }) { const { doctor } = await import('./doctor.js'); return doctor(paths.cwd, env, terminal); } },
};
function help(terminal: Terminal, name?: string): void {
  terminal.write('Usage: npx ripcord <command>');
  terminal.write('');
  const argumentsText: Record<string, string> = { drill: '[--fresh] [--kill-at N]', start: '[--hours N] [--limit N]', report: '[--shift id]', show: '<change>', find: '<file>:<line>', undo: '<change> [--yes]' };
  for (const key of ['drill', 'doctor', 'start', 'status', 'report', 'show', 'find', 'undo']) {
    const command = commands[key];
    if (!command || name && key !== name) continue;
    terminal.write(`  ${(key + (argumentsText[key] ? ' ' + argumentsText[key] : '')).padEnd(32)} ${command.description}`);
  }
  terminal.write('');
  terminal.write('Examples:');
  terminal.write(`${name ?? 'start'}:`);
  terminal.write(`  ${name ? commands[name]?.example ?? 'npx ripcord doctor' : 'npx ripcord start --hours 6 --limit 15'}`);
  terminal.write('show:');
  terminal.write('  npx ripcord show c-0123456789');
}
function stepArguments(argv: string[]): string[] {
  const args: string[] = [];
  for (let index = 0; index < argv.length; index++) {
    const option = argv[index] ?? '';
    if (option === '--') { args.push(...argv.slice(index)); break; }
    const value = argv[index + 1];
    if (option === '--kill-at' && value !== undefined && /^-\d/u.test(value)) {
      args.push(`--kill-at=${value}`);
      index++;
    } else args.push(option);
  }
  return args;
}
function argumentsFor(argv: string[]) {
  try { return parseArgs({ args: stepArguments(argv), allowPositionals: true, options: {
    help: { type: 'boolean', short: 'h' }, version: { type: 'boolean' }, yes: { type: 'boolean' }, shift: { type: 'string' },
    hours: { type: 'string' }, limit: { type: 'string' }, until: { type: 'string' }, fresh: { type: 'boolean' }, 'kill-at': { type: 'string' },
  }, tokens: true }); }
  catch { throw new CommandError('Unknown or incomplete option; use npx ripcord --help for an example.', 2); }
}
export function loadEnvironment(cwd: string): void {
  const file = join(cwd, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
function nightFailure(argv: string[], error: unknown): void {
  if (argv[0] !== 'night') return;
  if (!(error instanceof CommandError) && !(error instanceof ProgramNotFound)) throw error;
  if (process.connected) process.send?.({ type: 'ended', code: error instanceof CommandError ? error.exitCode : 1 });
}
async function commandFailure(name: string | undefined, error: unknown, env: NodeJS.ProcessEnv): Promise<unknown> {
  if (name !== 'undo' || error instanceof CommandError) return error;
  const { temporaryFailure, checkReason } = await import('./night-checks.js');
  if (!temporaryFailure(error)) return error;
  return new CommandError(`${checkReason(error, env).replace(/[.!?]$/u, '')}. Nothing was merged by this command; try again when the service answers.`, 3);
}
export async function runCli(argv: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv; terminal?: Terminal } = {}): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  const terminal = options.terminal ?? createTerminal(env);
  try {
    return await dispatch(argv, cwd, env, terminal);
  } catch (error) {
    nightFailure(argv, error);
    error = await commandFailure(argv[0], error, env);
    const message = error instanceof CommandError || error instanceof ProgramNotFound ? error.message : 'The command could not finish; check the stored files and configuration, then try again.';
    const marked = (text: string): string => argv[0] === 'drill' && !text.startsWith('DRILL') ? `DRILL ${text}` : text;
    terminal.write(marked(message));
    if (env.RIPCORD_DEBUG === '1' && error instanceof Error) for (const line of (error.stack ?? error.message).split('\n')) terminal.write(marked(line));
    return error instanceof CommandError ? error.exitCode : 1;
  }
}
function optionalContext(values: ReturnType<typeof argumentsFor>['values']) {
  return {
    ...(values.shift === undefined ? {} : { shift: values.shift }),
    ...(values.until === undefined ? {} : { until: values.until }),
    ...(values.hours === undefined ? {} : { hours: values.hours }),
    ...(values.limit === undefined ? {} : { limit: values.limit }),
    ...(values.fresh === undefined ? {} : { fresh: values.fresh }),
    ...(values['kill-at'] === undefined ? {} : { killAt: values['kill-at'] }),
  };
}
async function dispatch(argv: string[], cwd: string, env: NodeJS.ProcessEnv, terminal: Terminal): Promise<number> {
    const parsed = argumentsFor(argv);
    const [name, ...args] = parsed.positionals;
    if (parsed.values.version) { terminal.write(version); return 0; }
    if (!name) {
      if (!parsed.values.help && argv.length) throw new CommandError('Choose a command; use npx ripcord --help.', 2);
      help(terminal); return 0;
    }
    const command = Object.hasOwn(commands, name) ? commands[name] : undefined;
    if (!command) throw new CommandError('Unknown command; use npx ripcord --help for an example.', 2);
    if (parsed.values.help) { help(terminal, name); return 0; }
    const extra = parsed.tokens.some(token => token.kind === 'option' && !command.flags.includes(token.name));
    if (extra || args.length !== Number(command.argument)) throw new CommandError(`Wrong arguments; use ${command.example}.`, 2);
    const result = await command.run({ paths: locations(cwd, env), env, terminal, args, yes: parsed.values.yes ?? false,
      ...optionalContext(parsed.values) });
    return typeof result === 'number' ? result : 0;
}
