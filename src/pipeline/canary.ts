import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { Unavailable, type Shift } from '../durable/index.js';
import { commitAuthor } from './names.js';
import { summary } from './log.js';
import { duration } from './step-text.js';
import { json, reasonOf, throwIfBudgetExceeded, value } from './state.js';
import { canaryEpoch } from './epochs.js';
import { waitForAnalysis } from './sonar-analysis.js';
import type { ItemFacts, Tools } from './tools.js';

export function canaryBranch(shift: string): string {
  return `ripcord/canary-${createHash('sha256').update(shift).digest('hex').slice(0, 8)}`;
}
export const canarySource = `export function ripcordCanary(value, flag) {
  let count = value;
  count = count;
  if (value === value) count += 1;
  if (flag) return count;
  else if (flag) return 0;
  return count;
}
`;
function sourceFile(tools: Tools): string {
  const first = tools.target.source[0] ?? '';
  const prefix = first.split('/').filter((part, index, parts) => index < parts.length - 1 && !/[?*[{]/u.test(part)).join('/');
  return prefix ? `${prefix}/lib/ripcord-canary.js` : 'lib/ripcord-canary.js';
}
async function commitCanary(tools: Tools, shift: Shift, base: string): Promise<string> {
  const name = canaryBranch(shift.id).replace('/', '-');
  const kept = await tools.hub.kept(name);
  if (kept) return kept;
  const prepared = await tools.workspace.prepare(base);
  const folder = await tools.hub.folder(base, { root: prepared.root, label: 'canary' });
  try {
    const file = sourceFile(tools);
    const exists = await tools.hub.git.run(['--literal-pathspecs', 'ls-tree', '--name-only', base, '--', file]);
    if (exists.trim()) throw new Error(`Canary file already exists: ${file}`);
    await tools.files.mkdir(dirname(join(folder.path, file)), { recursive: true });
    await tools.files.writeFile(join(folder.path, file), canarySource, { flag: 'wx' });
    const snapshot = await tools.hub.snapshot(folder, { parent: base, message: 'Ripcord SonarQube canary', author: commitAuthor });
    if (!snapshot.changed.includes(file)) throw new Error('The canary file was not included in its commit');
    await tools.hub.keep(name, snapshot.commit);
    return snapshot.commit;
  } finally { await tools.hub.close(folder); }
}
export async function checkCanary(tools: Tools, shift: Shift, base: string, signal?: AbortSignal): Promise<ItemFacts['canary']> {
  const item = tools.durable.ledger.addItem({ shift: shift.id, name: 'canary', title: 'SonarQube canary', payload: null });
  const judged = await storedGate(tools, item.key);
  if (judged !== 'unknown') return judged;
  if (item.closed !== null) return 'unknown';
  const epoch = await canaryEpoch(tools, item.key);
  const result = await tools.durable.runSteps({ item: item.key, epoch, ...(signal ? { signal } : {}), steps: [
    { id: 'commit', run: async () => ({ commit: await commitCanary(tools, shift, base) }) },
    { id: 'publish', run: async prior => {
      const commit = value<{ commit: string }>(prior.commit).commit;
      const branch = canaryBranch(shift.id);
      await tools.github.pushBranch({ hub: tools.hub, commit, branch, expected: await tools.github.branchHead(branch) });
      const pull = await tools.github.ensurePullRequest({ branch, base: tools.target.baseBranch, head: commit,
        title: 'Canary: SonarQube must reject this', body: 'Intentional bugs to check that SonarQube rejects this commit. Do not merge.', draft: false });
      return { number: pull.number, commit, url: pull.url };
    } },
    { id: 'gate', run: async prior => {
      const published = value<{ number: number; commit: string }>(prior.publish);
      const started = tools.clock.now().getTime();
      const reanalyses = await waitForAnalysis({ ...published, tools, shift: shift.id, item: item.key,
        scope: `${epoch}:${published.commit}`, label: 'Canary', ...(signal ? { signal } : {}) });
      const gate = await tools.sonar.gate({ ...published, ...(signal ? { signal } : {}) });
      if (gate.status === 'NONE') throw new Unavailable('SonarQube has no computed quality gate for the planted bug');
      const elapsed = duration((tools.clock.now().getTime() - started) / 1000);
      summary(tools, shift.id, 'canary-result', gate.status === 'ERROR'
        ? `SonarQube rejected our planted bug after ${elapsed}, as it should.`
        : `SonarQube did not reject our planted bug after ${elapsed}. Quality gate ${gate.status}.`);
      return json({ result: gate.status === 'ERROR' ? 'rejected' : 'not_rejected', gate, reanalyses });
    } },
    { id: 'close', run: async prior => {
      await closeCanary(tools, value<{ number: number }>(prior.publish).number);
      return null;
    } },
  ] });
  throwIfBudgetExceeded(result);
  if (result.status !== 'succeeded') {
    if (result.status === 'failed' || result.status === 'poisoned') tools.durable.ledger.appendEvent({ shift: shift.id, item: item.key,
      kind: 'canary-unavailable', level: 'WARN', message: `Canary ${result.step} could not finish: ${reasonOf(result.evidence)}` });
    return storedGate(tools, item.key);
  }
  tools.durable.ledger.closeItem(item.key, 'not_checked', 'Canary completed.');
  return value<{ result: ItemFacts['canary'] }>(result.results.gate).result;
}
async function closeCanary(tools: Tools, number: number): Promise<void> {
  if ((await tools.github.openPullRequests()).some(pull => pull.number === number)) await tools.github.closePullRequest(number);
}
export async function finishCanary(tools: Tools, shift: Shift): Promise<void> {
  for (const pull of await tools.github.openPullRequests()) {
    if (pull.headRefName === canaryBranch(shift.id)) await tools.github.closePullRequest(pull.number);
  }
}
export async function storedGate(tools: Tools, item: string): Promise<NonNullable<ItemFacts['canary']>> {
  const rows = await tools.durable.journal.list({ taskId: item, status: 'succeeded' });
  const gate = rows.find(row => /^canary(?:-\d+)?$/u.test(row.epochId) && row.stepId === 'gate');
  if (!gate) return 'unknown';
  const result = value<{ result: ItemFacts['canary'] }>(gate.result).result;
  const closed = rows.some(row => row.epochId === gate.epochId && row.stepId === 'close');
  const published = rows.find(row => row.epochId === gate.epochId && row.stepId === 'publish');
  if (!closed && published && !tools.durable.ledger.events(0, { item, kind: 'canary-left-open' }).length) {
    const number = value<{ number: number }>(published.result).number;
    tools.durable.ledger.appendEvent({ shift: tools.durable.ledger.requireItem(item).shift, item, level: 'WARN',
      kind: 'canary-left-open', message: `Canary pull request #${String(number)} is still open. Closing it will be tried again at the end.` });
  }
  return result;
}
