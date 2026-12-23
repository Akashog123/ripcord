import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { functionModel } from '@future-agi/omega-core/testing';
import type { ModelRequest } from '@future-agi/omega-core';
import { createCrew } from '../crew/agents.js';
import { loadConfig } from '../config.js';
import { Hub } from '../git/hub.js';
import { createTools, type Durable, type Tools } from '../pipeline/tools.js';
import { baseEnv, runProcess } from '../process/run-process.js';
import { createRedactor } from '../redact.js';
import { createSonarClient } from '../sonar/client.js';
import { runTirion } from '../tirion/runner.js';
import { drillTarget, readFixture } from './fixture.js';

const program = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './program.ts' : './program.js', import.meta.url));
const redact = createRedactor([]);
function answer(request: ModelRequest): object {
  const names = [...new Set(JSON.stringify(request.messages).match(/c-[a-f\d]{10}/gu) ?? [])];
  switch (request.agent.name) {
    case 'advisory-reader': return { names };
    case 'advisory-checker': return { changes: names.map(name => ({ name, fixes: true, quote: '+export const escaped = true;', why: 'Escapes credentials' })) };
    case 'surveyor': return { groups: [{ risk: 'DRILL recorded repository', names }] };
    case 'ranker': return { order: names.map(name => ({ name, why: 'Dispatcher: check the recorded change' })) };
    case 'planner': return { mustGo: ['The target change'], mustStay: ['Independent later work'], trap: 'Preserve query handling and later tests', files: [] };
    case 'inspector': return { verdict: 'no_objection' };
    default: throw new Error('Unknown DRILL crew agent');
  }
}
export async function startSonar(root: string): Promise<{ url: string; close(): Promise<void> }> {
  const child = fork(program, ['sonar', root], { execArgv: ['--disable-warning=ExperimentalWarning'], env: baseEnv(process.env), stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  child.stdout?.on('data', chunk => { redact(String(chunk)); });
  child.stderr?.on('data', chunk => { redact(String(chunk)); });
  const exited = new Promise<void>(resolve => { child.once('exit', () => { resolve(); }); });
  try {
    const port = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => { reject(new Error('DRILL SonarQube did not start')); }, 10_000);
      const fail = (): void => { clearTimeout(timer); reject(new Error('DRILL SonarQube stopped')); };
      child.once('error', fail); child.once('exit', fail);
      child.once('message', message => {
        clearTimeout(timer); child.off('exit', fail); child.off('error', fail);
        if (typeof message === 'object' && 'port' in message && typeof message.port === 'number') resolve(message.port);
        else reject(new Error('DRILL SonarQube returned no port'));
      });
    });
    return { url: `http://127.0.0.1:${String(port)}`, async close() {
      if (child.connected) child.disconnect();
      await exited;
    } };
  } catch (error) { child.kill(); await exited; throw error; }
}
function localGitHub(root: string, hub: Hub): Tools['github'] {
  let queue: Promise<unknown> = Promise.resolve();
  const call = <T>(operation: string, input: object = {}): Promise<T> => {
    const pending = queue.then(async () => {
      const result = await runProcess({ command: process.execPath, args: ['--disable-warning=ExperimentalWarning', program, 'gh', root], cwd: root,
        env: baseEnv(process.env), input: JSON.stringify({ operation, input }), timeoutMs: 10_000, redact });
      if (result.exitCode !== 0 || result.spawnError || result.truncated || result.lingering) throw new Error('DRILL GitHub stand-in could not finish');
      return JSON.parse(result.stdout) as T;
    });
    queue = pending.catch(() => undefined);
    return pending;
  };
  const reopen: Tools['github']['reopenPullRequest'] = (number, head) => call('reopen', { number, head });
  return {
    securityAdvisories() {
      return Promise.resolve([{ ghsa_id: 'GHSA-aaaa-bbbb-cccc', cve_id: 'CVE-2026-12345', summary: 'Escape credentials',
        description: 'Credentials must be escaped.', published_at: new Date().toISOString(), withdrawn_at: null }]);
    },
    async branchHead(branch) { return (await hub.git.run(['ls-remote', '--heads', 'origin', `refs/heads/${branch}`])).trim().split(/\s/u)[0] ?? ''; },
    async pushBranch(input) {
      const head = (await hub.git.run(['ls-remote', '--heads', 'origin', `refs/heads/${input.branch}`])).trim().split(/\s/u)[0] ?? '';
      if (head === input.commit) return;
      await hub.git.run(['push', `--force-with-lease=refs/heads/${input.branch}:${input.expected}`, 'origin', `${input.commit}:refs/heads/${input.branch}`]);
    },
    ensurePullRequest: input => call('ensure', input), openPullRequests: () => call('open'),
    closePullRequest: async number => { await call('close', { number }); return 'CLOSED'; },
    reopenPullRequest: reopen, reanalyse: reopen,
    mergePullRequest: () => Promise.reject(new Error('DRILL never merges pull requests')),
  };
}
export async function makeDrillTools(root: string, durable: Durable, log: Tools['log'], sonarUrl: string): Promise<Tools> {
  const target = drillTarget(root);
  const config = loadConfig({ TARGET_REPO_PATH: root, WORKERS: '4', MAX_ATTEMPTS_PER_CHANGE: '2', MAX_USD_BUDGET: '100',
    OMEGA_MODEL: 'drill:planner', OMEGA_INSPECTOR_MODEL: 'drill:inspector', SONAR_HOST_URL: sonarUrl }, root);
  const hub = await Hub.open({ path: join(root, 'hub.git'), origin: join(root, 'remote.git'), redact });
  const prepared = { root: join(root, 'folders'), hash: 'drill', nodeModules: join(root, 'empty-packages') };
  await mkdir(prepared.root, { recursive: true });
  await mkdir(prepared.nodeModules, { recursive: true });
  const securityChange = (await readFixture(root)).recordings.find(change => change.number === 104);
  const providers = [config.omegaModel, config.omegaInspectorModel].map(id => functionModel({ id, billing: 'free', honorsMaxOutputTokens: true,
    hardBudget: { estimateInputTokens: () => 100_000 }, respond: request => ({ content: JSON.stringify(request.agent.name === 'advisory-reader'
      ? { names: securityChange ? [`c-${securityChange.commit.slice(0, 10)}`] : [] } : answer(request)), usage: { inputTokens: 10, outputTokens: 10 } }) }));
  const crew = createCrew({ hub, providers, traceFile: join(root, 'crew-trace.json'), config: { model: config.omegaModel, inspectorModel: config.omegaInspectorModel, maxRunUsd: 100,
    priceTable: Object.fromEntries(providers.map(provider => [provider.id, { inputPerMillionUsd: 1, outputPerMillionUsd: 1 }])) } });
  return createTools(config, target, { durable, log, stateRoot: root, crew, github: localGitHub(root, hub),
    sonar: createSonarClient({ project: 'drill', hostUrl: sonarUrl }),
    tirion: options => runTirion({ ...options, command: process.execPath, commandArgs: ['--disable-warning=ExperimentalWarning', program, 'tirion', root], stateRoot: root, env: baseEnv(process.env) }),
    workspace: { hub, prepare: () => Promise.resolve(prepared), sweep: () => hub.sweep(prepared.root) } });
}
