import type { Card, ReportFacts } from '../report/types.js';
import type { Terminal } from './terminal.js';
import { CommandError, terminalText } from './terminal.js';
import { Unavailable } from '../durable/errors.js';
import { duration, localTime } from './presentation.js';
import { temporaryFailure } from './night-checks.js';
import { checkUndoAdvisories, type AdvisoryServices } from './undo-advisories.js';
import { securityFixKind, securityFixLines } from '../report/wording.js';
import { plainText } from '../report/presentation.js';

export class MergeDifference extends Error {
  constructor(names: string[]) { super(`The merge differs from the baseline: ${names.slice(0, 3).join('; ')}`); }
}

export interface UndoServices extends AdvisoryServices {
  pull(number: number): Promise<{ state: string; headRefOid: string; baseRefName: string }>;
  gate(number: number, commit: string): Promise<string>;
  main(): Promise<string>;
  checkMerge(card: Card, main: string): Promise<void>;
  ready(number: number, head: string): Promise<void>;
  merge(input: { number: number; head: string; base: string }): Promise<string>;
  mergeCommit(number: number): Promise<string | null>;
  firstParent(commit: string): Promise<string>;
  testedMain(commit: string): Promise<string | null>;
  recordMerge(commit: string, main: string): Promise<void>;
}
function check(terminal: Terminal, name: string, passed: boolean, next: string): void {
  terminal.write(`${name}: ${passed ? 'ok' : 'refused'}`);
  if (!passed) throw new CommandError(next, 3);
}
async function confirmation(card: Card, yes: boolean, terminal: Terminal): Promise<void> {
  if (card.outcome === 'brings_back') {
    check(terminal, 'Advisory recorded', card.flaw !== null, 'No advisory text is stored; inspect the card before merging.');
    if (!terminal.interactive) throw new CommandError('The advisory must be typed on a terminal; run this command in a terminal without redirecting input.', 3);
    const ids = (card.flaw ?? '').split(' or ');
    check(terminal, 'Advisory confirmation', ids.includes(await terminal.question(`Type the advisory ${terminalText(card.flaw ?? '')}: `)),
      'The advisory did not match; inspect the card and run npx ripcord undo again.');
  }
  if (yes && card.outcome !== 'brings_back') return;
  if (!terminal.interactive) throw new CommandError('Confirmation needs a terminal; use --yes only after reviewing the card.', 3);
  check(terminal, 'Change confirmation', await terminal.question(`Type ${card.name}: `) === card.name,
    'The change name did not match; review the card and run npx ripcord undo again.');
}
function errorText(error: unknown): string { return terminalText(error instanceof Error ? error.message : String(error)); }
async function checkMovedMain(card: Card, main: string, services: UndoServices, terminal: Terminal): Promise<void> {
  const estimate = card.checkMinutes === null ? 'duration not recorded' : `about ${duration(card.checkMinutes * 60_000)}`;
  terminal.write(`${localTime(new Date())} Main moved since that night. Running the suite on today's main, then on the merge, ${estimate}.`);
  try { await services.checkMerge(card, main); terminal.write('Merge suite and checks: ok'); }
  catch (error) {
    terminal.write('Merge suite and checks: refused');
    if (!(error instanceof MergeDifference) && temporaryFailure(error)) throw error;
    const reason = error instanceof MergeDifference ? errorText(error) : `The merge could not be checked: ${errorText(error)}`;
    throw new CommandError(`${reason}; inspect the target before trying again.`, 3);
  }
}
async function verifyParent(commit: string, main: string, services: UndoServices): Promise<void> {
  let parent: string;
  try { parent = await services.firstParent(commit); }
  catch (error) { throw new CommandError(`Merged: ${commit}. The first parent could not be checked: ${errorText(error)}; run the suite on main now.`, 3); }
  if (parent !== main) throw new CommandError(`Merged, but main had moved to ${parent}. This combination was not tested: run the suite on main now.`, 3);
}
async function approvedMerge(card: Card, number: number, final: string, branch: string, main: string, services: UndoServices, terminal: Terminal): Promise<void> {
  let madeReady = false;
  let commit: string;
  try {
    if (card.outcome === 'brings_back' || card.pull?.draft) { await services.ready(number, final); madeReady = true; }
    const rechecked = await services.pull(number);
    if (rechecked.headRefOid !== final) throw new Error('The pull request head moved');
    if (rechecked.baseRefName !== branch) throw new Error('The pull request base changed');
    if (rechecked.state !== 'OPEN') throw new Error('The pull request is closed');
    if (await services.main() !== main) throw new Error('Fork main moved after confirmation; run the same command again to check the new merge');
    commit = await services.merge({ number, head: final, base: branch });
  } catch (error) {
    const reason = error instanceof Unavailable ? 'GitHub was not reachable or could not confirm the merge' : errorText(error);
    throw new CommandError(`Nothing is known to be merged: ${reason}.${madeReady ? ' The pull request is no longer a draft.' : ''} Run the same command again to check GitHub.`);
  }
  terminal.write(`Merged: ${commit}`);
  try { await services.recordMerge(commit, main); }
  catch (error) { terminal.write(`The tested main could not be stored: ${errorText(error)}. A repeated undo will not know it.`); }
  await verifyParent(commit, main, services);
}
export type UndoFacts = Required<Pick<ReportFacts, 'cards' | 'pendingCards' | 'repo'>>;
function checkSecurityFix(card: Card, yes: boolean, facts: UndoFacts, terminal: Terminal): void {
  const warnings = securityFixLines(card, facts);
  for (const warning of warnings) terminal.write(terminalText(plainText(warning)));
  const kind = securityFixKind(card, facts);
  if (yes && kind !== null) throw new CommandError(`This rollback changes lines of ${kind}; run npx ripcord undo without --yes and type the change name in a terminal.`, 3);
}
export async function undoCard(card: Card, base: string, branch: string, yes: boolean, services: UndoServices, terminal: Terminal,
  canary: ReportFacts['canary']['result'], facts: UndoFacts): Promise<void> {
  base = card.base || base;
  check(terminal, 'Card outcome', ['ready', 'brings_back'].includes(card.outcome),
    'This card cannot be merged; use npx ripcord show to inspect its outcome.');
  check(terminal, 'Stored final and pull request', card.final !== null && card.pull !== null,
    'The card has no verified final commit or pull request; inspect npx ripcord report.');
  const final = card.final;
  const pull = card.pull;
  if (!final || !pull) return;
  const current = await services.pull(pull.number);
  check(terminal, 'Pull request head and base', current.headRefOid === final && current.baseRefName === branch,
    'The pull request moved; do not merge it until its new head has been checked.');
  if (current.state === 'MERGED') {
    const commit = await services.mergeCommit(pull.number);
    if (!commit) throw new CommandError('The merge commit is unknown; run the same command again to check.');
    const testedMain = await services.testedMain(commit);
    if (!testedMain) {
      terminal.write(`Already merged: ${commit}. It is not known here whether this combination was tested.`);
      return;
    }
    terminal.write(`Already merged: ${commit}`);
    await verifyParent(commit, testedMain, services);
    return;
  }
  check(terminal, 'Pull request open', current.state === 'OPEN', 'The pull request is not open; inspect it before trying again.');
  check(terminal, 'SonarQube gate for final', await services.gate(pull.number, final) === 'OK',
    'SonarQube is not OK for the final commit; wait for its analysis and try again.');
  const main = await services.main();
  terminal.write(`Fork main at base: ${main === base ? 'ok' : 'moved, checking merge'}`);
  if (main !== base) await checkMovedMain(card, main, services, terminal);
  if (canary !== 'rejected') terminal.write('SonarQube did not reject the planted bug that night, so its OK says little.');
  checkSecurityFix(card, yes, facts, terminal);
  await checkUndoAdvisories(card, yes, services, terminal);
  await confirmation(card, yes, terminal);
  check(terminal, 'Fork main recheck', await services.main() === main,
    'Fork main moved during confirmation; run the same command again to check the new merge.');
  await approvedMerge(card, pull.number, final, branch, main, services, terminal);
}
