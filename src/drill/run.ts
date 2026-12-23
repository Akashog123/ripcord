import { join, dirname } from 'node:path';
import { countText } from '../durable/count.js';
import { writeFile } from 'node:fs/promises';
import { acquireInstanceLock, AlreadyRunningError, openDurable } from '../durable/index.js';
import { recordResume, recordShiftStart, resumeLog } from '../pipeline/resume.js';
import { logWord } from '../pipeline/log.js';
import { survey, probeAndRank, changeItems } from '../pipeline/survey.js';
import { checkCanary, finishCanary } from '../pipeline/canary.js';
import { undoChange } from '../pipeline/change.js';
import { releaseUnusedAttemptReservations } from '../pipeline/meter.js';
import * as steps from '../pipeline/steps.js';
import type { Durable, Tools } from '../pipeline/tools.js';
import { outcomes as outcomeWords } from '../report/card.js';
import type { Outcome } from '../report/types.js';
import { collectFacts } from '../report/collect.js';
import { writeReports } from '../report/index.js';
import { CommandError, type Terminal } from '../cli/terminal.js';
import { buildFixture, readFixture, type Fixture } from './fixture.js';
import { drillPath, exists, plainDirectory, resetUnbuilt, selectDrill } from './storage.js';
import { makeDrillTools, startSonar } from './tools.js';
import { DrillLog } from './log.js';
import { pacedDurable } from './pace.js';
import { suiteQueue } from '../rehearse/suite-queue.js';

export interface DrillOptions { cwd: string; fresh?: boolean; killAt?: number; terminal: Pick<Terminal, 'write'> }
const outcomes: Outcome[] = ['ready', 'unwitnessed', 'tangled', 'brings_back', 'gave_up', 'not_checked'];
function outcomeText(outcome: string | null): string {
  const known = outcomes.find(value => value === outcome);
  return known ? outcomeWords[known] : 'unknown';
}
function events(tools: Tools, options: DrillOptions): () => void {
  let starts = 0;
  return tools.durable.ledger.onEvent(event => {
    const word = logWord(event);
    if (word) tools.log.append(event, word);
    if (event.kind !== 'started') return;
    starts++;
    if (starts === options.killAt) process.kill(process.pid, 'SIGKILL');
  });
}
async function report(tools: Tools, root: string, shift: string): Promise<void> {
  const facts = await collectFacts({ ...tools.durable, evidence: tools.evidence, git: tools.hub.git, redact: tools.redact, shift, repo: 'drill/router' });
  facts.headline = 'DRILL: the cord was pulled, not the plug';
  facts.sentence = 'DRILL checks use local stand-ins. No remote service was contacted.';
  await writeReports(facts, root);
}
async function resume(tools: Tools, shift: string): Promise<number> {
  const ledger = tools.durable.ledger;
  const records = await tools.durable.journal.list({});
  const saved = records.filter(record => record.status === 'succeeded').length;
  const last = ledger.events().at(-1);
  const seconds = last ? Math.max(0, Math.floor((Date.now() - Date.parse(last.time)) / 1000)) : 0;
  tools.log.append({ sequence: 0, time: new Date().toISOString(), shift, kind: 'resume', level: 'INFO', data: null,
    message: `Found ${countText(changeItems(tools, shift, true).length, 'open change')}. Down for ${countText(seconds, 'second')}.` }, 'RESUME');
  recordResume(tools, ledger.resumeShift(shift));
  releaseUnusedAttemptReservations(tools, shift);
  ledger.settleOpen(shift);
  await resumeLog(tools, ledger.requireShift(shift));
  return saved;
}
async function work(tools: Tools, root: string, shift: string, canary: 'rejected' | 'not_rejected' | 'unknown'): Promise<void> {
  const queue = changeItems(tools, shift, true);
  let progress = Promise.resolve();
  const worker = async (): Promise<void> => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const result = await undoChange({ item, tools, canary });
      if (result.status !== 'closed') throw new Error('DRILL change was not closed; restart the drill.');
      progress = progress.then(() => report(tools, root, shift));
      await progress;
    }
  };
  const results = await Promise.allSettled(Array.from({ length: tools.config.workers }, worker));
  const failed = results.find(result => result.status === 'rejected');
  if (failed?.status === 'rejected') throw failed.reason;
}
function table(tools: Tools, fixture: Fixture, shift: string, output: DrillOptions['terminal']): number {
  let correct = 0;
  output.write('DRILL Change | Outcome | What happened');
  for (const recording of fixture.recordings) {
    const item = tools.durable.ledger.requireItem(`${shift}/c-${recording.commit.slice(0, 10)}`);
    if (item.outcome === recording.outcome) correct++;
    output.write(`DRILL #${String(recording.number)} | ${outcomeText(item.outcome)} | ${item.reason ?? 'No reason recorded.'}`);
  }
  output.write(`DRILL ${String(correct)} of 10 outcomes as expected`);
  return correct === 10 ? 0 : 1;
}
async function execute(root: string, fixture: Fixture, durable: Durable, options: DrillOptions): Promise<number> {
  suiteQueue.widen(4);
  const server = await startSonar(root);
  let tools: Tools | undefined;
  let unsubscribe: (() => void) | undefined;
  try {
    tools = await makeDrillTools(root, pacedDurable(durable), new DrillLog(root, text => { options.terminal.write(text); }), server.url);
    const leftovers = await tools.endProcessesUnder(join(root, 'folders'), { programs: ['node', 'git'] });
    if (leftovers.foreign.length || leftovers.survived.length) throw new CommandError('DRILL work folders still have writers; stop them and try again.', 3);
    await tools.hub.recover(); await tools.workspace.sweep();
    const saved = durable.ledger.database.prepare('SELECT id FROM shift WHERE id = ?').get('drill');
    const previous = saved ? durable.ledger.requireShift('drill') : undefined;
    const skipped = previous ? await resume(tools, previous.id) : 0;
    const shift = previous ?? durable.ledger.startShift({ id: 'drill', mode: 'drill', baseCommit: fixture.base, plannedEnd: new Date(Date.now() + 86_400_000) });
    if (!previous) recordShiftStart(tools, shift);
    unsubscribe = events(tools, options);
    await survey(tools, shift);
    const canary = await checkCanary(tools, shift, fixture.base);
    await probeAndRank(tools, shift, 'survey', steps);
    await work(tools, root, shift.id, canary);
    await finishCanary(tools, shift);
    durable.ledger.endShift(shift.id);
    await report(tools, root, shift.id);
    const exit = table(tools, fixture, shift.id, options.terminal);
    options.terminal.write(`DRILL ${countText(skipped, 'finished step was not run again', 'finished steps were not run again')}.`);
    options.terminal.write(`DRILL HTML report: ${join(root, 'morning-report.html')}`);
    options.terminal.write('DRILL Run npx ripcord doctor to prepare a real night.');
    await writeFile(join(root, '.finished'), 'DRILL complete\n');
    return exit;
  } finally { unsubscribe?.(); await tools?.lessons.close(); await server.close(); }
}
export async function runDrill(options: DrillOptions): Promise<number> {
  if (options.killAt !== undefined && (!Number.isSafeInteger(options.killAt) || options.killAt < 1)) throw new CommandError('DRILL --kill-at needs a positive whole step number.', 2);
  options.terminal.write('DRILL. Press Ctrl+C or kill this process at any time, then run the same command again.');
  const kill = process.platform === 'win32' ? `taskkill /PID ${String(process.pid)} /T /F` : `kill -9 ${String(process.pid)}`;
  options.terminal.write(`DRILL Process ${String(process.pid)}: ${kill}`);
  const base = drillPath(options.cwd);
  await plainDirectory(dirname(base)); await plainDirectory(base);
  let lock;
  try { lock = acquireInstanceLock(join(base, 'instance.lock')); }
  catch (error) {
    if (error instanceof AlreadyRunningError) throw new CommandError('DRILL is already running. Stop that drill before starting another.', 3);
    throw error;
  }
  let durable: Durable | undefined;
  try {
    const root = await selectDrill(base, options.fresh ?? false);
    const ready = await exists(join(root, 'fixture.json'));
    if (!ready) await resetUnbuilt(root);
    const fixture = ready ? await readFixture(root) : await buildFixture(root);
    durable = await openDurable({ lock, file: join(root, 'state.db'), outcomes });
    return await execute(root, fixture, durable, options);
  } finally { await durable?.close(); lock.release(); }
}
