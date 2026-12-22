import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { loadConfig } from '../config.js';
import { acquireInstanceLock, AlreadyRunningError, openDurable, type Shift } from '../durable/index.js';
import { priceTableFor } from '../model-prices.js';
import { createTools, type Tools } from '../pipeline/tools.js';
import { runShift, WorkspaceBusy } from '../pipeline/shift.js';
import { findProgram } from '../process/programs.js';
import { createRedactor } from '../redact.js';
import { loadTarget } from '../target/target.js';
import { nightReporter } from './night-report.js';
import { identifiedSteps } from './night-steps.js';
import { nightLog } from './night-log.js';
import { OpeningDeadline, waitForTools } from './night-open.js';
import { missingReports, recordProgramStart, restoredBudget } from './night-start.js';
import { recordFailure } from './night-errors.js';
import { programVersions } from './program-versions.js';
import { outcomes } from './stored.js';
import { shiftArguments, type StartContext } from './supervisor.js';
import { CommandError } from './terminal.js';

export async function sendMessage(message: { type: 'shift'; id: string } | { type: 'ended'; code: number } | { type: 'alive' }): Promise<void> {
  if (!process.connected) return;
  await new Promise<void>(resolve => {
    process.send?.(message, () => { resolve(); });
  });
}
export function stopRequests(controller: AbortController): () => void {
  const stop = (): void => { if (!controller.signal.aborted) controller.abort(new Error('Stopped by hand')); };
  const message = (value: unknown): void => { if (value !== null && typeof value === 'object' && 'type' in value && value.type === 'stop') stop(); };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const;
  for (const signal of signals) process.on(signal, stop);
  process.on('message', message);
  // Losing the supervisor is not a request to stop the crew.
  process.channel?.unref();
  return () => {
    for (const signal of signals) process.removeListener(signal, stop);
    process.removeListener('message', message);
  };
}
function configuration(context: StartContext) {
  shiftArguments(context);
  const env = { ...context.env,
    ...(context.hours === undefined ? {} : { SHIFT_DURATION_HOURS: context.hours }),
    ...(context.limit === undefined ? {} : { MAX_USD_BUDGET: context.limit }) };
  try {
    const config = loadConfig(env, context.paths.cwd);
    priceTableFor([config.omegaModel, config.omegaInspectorModel], config.priceTable);
    return config;
  } catch (error) {
    throw new CommandError(`${error instanceof Error ? error.message : 'Invalid configuration'}; fix .env and MODEL_PRICES, then run npx ripcord start again.`, 2);
  }
}
function targetFile(file: string) {
  try { return loadTarget(file); }
  catch { throw new CommandError('The target file could not be read; fix TARGET_FILE and its JSON settings, then run npx ripcord start again.', 2); }
}
async function recordStart(tools: Tools, shift: Shift, traceFile: string): Promise<void> {
  await recordProgramStart(tools.durable.ledger, { shift: shift.id, traceFile, budgetMicros: tools.config.maxUsdBudget * 1_000_000, versions: await programVersions() },
    () => sendMessage({ type: 'shift', id: shift.id }));
}
async function recoverReports(context: StartContext, tools: Tools): Promise<void> {
  for (const shift of missingReports(tools.durable.ledger)) {
    await nightReporter(context.paths, { ...tools, config: restoredBudget(tools.config, tools.durable.ledger, shift.id) })(shift);
  }
}
async function work(context: StartContext, signal: AbortSignal): Promise<number> {
  if (context.shift && !process.connected) throw new CommandError('Only the supervisor may select a shift; run npx ripcord start to resume it.', 2);
  let config = configuration(context);
  const target = targetFile(config.targetFile);
  try { findProgram(config.tirionBin, context.env); }
  catch { throw new CommandError('Tirion was not found; install it or set TIRION_BIN, then run npx ripcord start again.', 2); }
  const lock = acquireInstanceLock(join(context.paths.state, 'instance.lock'));
  let durable: Awaited<ReturnType<typeof openDurable>> | undefined;
  let tools: Tools | undefined;
  try {
    durable = await openDurable({ lock, file: join(context.paths.state, 'state.db'), outcomes, redact: createRedactor(config.secrets) });
    const previous = durable.ledger.openShift('live');
    const id = context.shift ?? (previous && Date.parse(previous.plannedEnd) > Date.now() ? previous.id : randomUUID());
    if (!/^[a-z\d][a-z\d._-]*$/iu.test(id)) throw new CommandError('The shift id is invalid; use npx ripcord status to inspect the stored shift.', 2);
    if (context.shift) {
      try { if (durable.ledger.requireShift(context.shift).mode !== 'live') throw new Error('Wrong mode'); }
      catch { throw new CommandError('That live shift was not found; inspect npx ripcord status before starting again.', 2); }
    }
    config = restoredBudget(config, durable.ledger, id);
    const plannedEnd = previous?.id === id ? previous.plannedEnd : new Date(Date.now() + config.shiftDurationHours * 3_600_000).toISOString();
    const directory = join(context.paths.state, 'traces');
    await mkdir(directory, { recursive: true });
    const traceFile = join(directory, `${id}-${new Date().toISOString().replaceAll(':', '-')}-${randomUUID()}.json`);
    await writeFile(traceFile, '[]', { flag: 'wx', mode: 0o600 });
    const log = nightLog(context.paths, context.env, context.terminal), core = durable;
    tools = await waitForTools(() => createTools(config, target, { durable: core, stateRoot: context.paths.state, traceFile, priceTable: config.priceTable, log }),
      signal, message => { log.appendLine(message); }, Date.parse(plannedEnd));
    await recoverReports(context, tools);
    const reporter = nightReporter(context.paths, tools);
    const activeTools = tools;
    const result = await runShift({ config, target, tools, signal, shiftId: id, plannedEnd, releaseLock: false, steps: identifiedSteps(),
      ...(context.shift ? { resumeShiftId: context.shift } : {}),
      onShift: shift => recordStart(activeTools, shift, relative(context.paths.cwd, traceFile).replaceAll('\\', '/')),
      onProgress: state => reporter(state.shift) });
    await reporter(result.shift);
    if (result.stopped === 'errors') throw new Error('The crew stopped after unexpected errors');
    return result.stopped === 'interrupted' ? 130 : 0;
  } finally {
    try { await tools?.lessons.close(); }
    finally { try { await durable?.close(); } finally { lock.release(); } }
  }
}
export function knownFailure(error: unknown): CommandError | undefined {
  if (error instanceof CommandError) return error;
  if (error instanceof AlreadyRunningError) return new CommandError('Another night holds the lock; wait for it to finish, then run npx ripcord start again.', 3);
  if (error instanceof WorkspaceBusy) return new CommandError('A process is still using the workspace; stop it and run npx ripcord start again.', 3);
  return undefined;
}
export async function runNight(context: StartContext): Promise<number> {
  const alive = setInterval(() => { void sendMessage({ type: 'alive' }); }, 30_000);
  alive.unref();
  const controller = new AbortController();
  const release = stopRequests(controller);
  let code: number;
  try { code = await work(context, controller.signal); }
  catch (error) {
    const known = knownFailure(error);
    const cancelled = controller.signal.aborted && (error === controller.signal.reason || error instanceof Error && error.name === 'AbortError');
    if (!known && !cancelled) {
      if (!controller.signal.aborted) recordFailure(context, error);
      throw error;
    }
    code = controller.signal.aborted ? 130 : known?.exitCode ?? 1;
    if (error instanceof OpeningDeadline) recordFailure(context, error);
    else if (known) context.terminal.write(known.message);
  } finally { clearInterval(alive); release(); }
  await sendMessage({ type: 'ended', code });
  return code;
}
