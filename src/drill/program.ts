import { readFile, writeFile, rename } from 'node:fs/promises';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { createServer } from 'node:http';
import type { Fixture } from './fixture.js';
import type { PullRequest } from '../github/github.js';

interface StoredPull extends Omit<PullRequest, 'state'> { state: 'OPEN' | 'CLOSED'; title: string; analysedAt: number }
interface Request { operation: string; input: Record<string, string | number | boolean> }
const [mode = '', root = ''] = process.argv.slice(2);
const stateFile = join(root, 'pulls.json');
async function pulls(): Promise<StoredPull[]> {
  try { return JSON.parse(await readFile(stateFile, 'utf8')) as StoredPull[]; }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
}
async function save(value: StoredPull[]): Promise<void> {
  await writeFile(stateFile + '.tmp', JSON.stringify(value));
  await rename(stateFile + '.tmp', stateFile);
}
async function github(): Promise<void> {
  const buffers: Buffer[] = [];
  for await (const chunk of process.stdin) buffers.push(Buffer.from(chunk as Uint8Array));
  const { operation, input } = JSON.parse(Buffer.concat(buffers).toString()) as Request;
  const all = await pulls();
  let result: unknown = null;
  if (operation === 'open') result = all.filter(pull => pull.state === 'OPEN');
  else if (operation === 'ensure') {
    let pull = all.find(pull => pull.headRefName === input.branch);
    if (!pull) {
      const number = all.length + 1;
      pull = { number, state: 'OPEN', headRefOid: String(input.head), headRefName: String(input.branch), baseRefName: String(input.base),
        isDraft: Boolean(input.draft), isCrossRepository: false, url: `http://127.0.0.1/drill/pull/${String(number)}`, title: String(input.title), analysedAt: Date.now() };
      all.push(pull);
    }
    if (pull.headRefOid !== input.head) pull.analysedAt = Date.now();
    Object.assign(pull, { headRefOid: input.head, isDraft: input.draft });
    result = pull;
    await save(all);
  } else if (operation === 'close') {
    const pull = all.find(pull => pull.number === input.number);
    if (pull) pull.state = 'CLOSED';
    await save(all);
  } else if (operation === 'reopen') {
    const pull = all.find(pull => pull.number === input.number && pull.headRefOid === input.head);
    if (!pull) throw new Error('DRILL pull request head does not match');
    pull.state = 'OPEN';
    result = pull;
    await save(all);
  } else throw new Error('Unknown DRILL GitHub operation');
  process.stdout.write(JSON.stringify(result));
}
function option(name: string): string {
  const value = process.argv[process.argv.indexOf(name) + 1];
  if (!value) throw new Error('Missing DRILL program argument');
  return value;
}
async function tirion(): Promise<void> {
  const task = await readFile(option('--prompt').slice(1), 'utf8');
  const fixture = JSON.parse(await readFile(join(root, 'fixture.json'), 'utf8')) as Fixture;
  const recording = fixture.recordings.find(entry => task.includes(entry.commit));
  if (!recording) throw new Error('No DRILL rollback recorded for this task');
  const first = task.includes('Evidence of the last failed attempt:') && /Evidence of the last failed attempt:\s+REPOSITORY_DATA_BEGIN_[^\n]+\nnull\n/u.test(task);
  for (const [file, text] of Object.entries(first && recording.first ? recording.first : recording.files)) {
    const folder = resolve(option('-C'));
    const destination = resolve(folder, file);
    const rel = relative(folder, destination);
    if (isAbsolute(rel) || rel.startsWith('..')) throw new Error('DRILL write leaves the folder');
    await writeFile(destination, text);
  }
  const cost = { total_tokens: 20, estimated_usd_micros: 0 };
  const result = { session_id: 'sess_aabbccdd', exit_classification: 'success', final_text: 'DRILL applied the recorded rollback. Independent changes were retained.',
    tool_calls: [{ name: 'edit' }], usage: { turn: cost, session: cost } };
  await writeFile(option('--result-file'), JSON.stringify(result));
  process.stdout.write(JSON.stringify(result) + '\n');
}
function rejected(pull: StoredPull): boolean { return /Canary:|#107\b/u.test(pull.title); }
async function sonar(): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const all = await pulls();
      const pull = all.find(pull => String(pull.number) === url.searchParams.get('pullRequest'));
      const status = pull && rejected(pull) ? 'ERROR' : 'OK';
      let body: unknown;
      if (url.pathname === '/api/project_analyses/search') body = { analyses: [] };
      else if (url.pathname === '/api/project_pull_requests/list') body = { pullRequests: all.filter(entry => Date.now() >= entry.analysedAt).map(entry => ({ key: String(entry.number), commit: { sha: entry.headRefOid }, analysisDate: new Date(entry.analysedAt).toISOString(), status: { qualityGateStatus: rejected(entry) ? 'ERROR' : 'OK' } })) };
      else if (url.pathname === '/api/measures/component') body = { component: { measures: [
        { metric: 'alert_status', value: status }, { metric: 'quality_gate_details', value: JSON.stringify({ level: status, conditions: [] }) }, { metric: 'new_lines', value: '1' },
      ] } };
      else if (url.pathname === '/api/issues/search') {
        const issues = status === 'ERROR' ? [{ key: 'drill-bug', rule: 'javascript:S2259', message: 'DRILL rollback brings an unbounded numeric limit back.', component: 'drill:src/limits.mjs', line: 5, type: 'BUG', severity: 'MAJOR' }] : [];
        body = { total: issues.length, issues };
      } else { response.writeHead(404); response.end(); return; }
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(body));
    })().catch(() => { response.writeHead(500); response.end('DRILL service could not read its state'); });
  });
  process.once('disconnect', () => { server.closeAllConnections(); server.close(); });
  await new Promise<void>((resolveReady, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolveReady(); });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('DRILL service has no port');
  process.send?.({ port: address.port });
}
try {
  if (mode === 'tirion') await tirion();
  else if (mode === 'gh') await github();
  else if (mode === 'sonar') await sonar();
  else throw new Error('Unknown DRILL program');
} catch {
  process.stderr.write('DRILL stand-in could not finish. Restart the drill.\n');
  process.exitCode = 1;
}
