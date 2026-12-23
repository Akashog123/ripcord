import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { startSonar } from '../src/drill/tools.js';
import { atomicJson } from '../src/drill/fixture.js';
import { rewriteTask } from '../src/pipeline/texts.js';
import { runTirion } from '../src/tirion/runner.js';
import { baseEnv, runProcess } from '../src/process/run-process.js';
import { createSonarClient } from '../src/sonar/client.js';
import { createRedactor } from '../src/redact.js';
import { withDirectory } from './fixtures/repo.js';

const program = fileURLToPath(new URL('../src/drill/program.ts', import.meta.url));
async function github(root: string, operation: string, input: object = {}): Promise<{ number: number; headRefOid: string }> {
  const result = await runProcess({ command: process.execPath, args: ['--disable-warning=ExperimentalWarning', program, 'gh', root], cwd: root,
    env: baseEnv(process.env), input: JSON.stringify({ operation, input }), timeoutMs: 10_000, redact: createRedactor([]) });
  expect(result.exitCode, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as { number: number; headRefOid: string };
}

it('runs GitHub and loopback SonarQube as child programs using the real client endpoints', async () => {
  await withDirectory(async root => {
    const server = await startSonar(root);
    const fetch = globalThis.fetch;
    const seen: string[] = [];
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      expect(url.hostname).toBe('127.0.0.1');
      seen.push(url.pathname);
      return fetch(input, init);
    });
    try {
      expect(new URL(server.url).hostname).toBe('127.0.0.1');
      const sonar = createSonarClient({ project: 'drill', hostUrl: server.url, sleep: async () => { await delay(25); } });
      await sonar.assertProject();
      for (const [index, title] of ['Canary: SonarQube must reject this', 'Undo #107: Bound numeric request limits', 'Undo #101: Return a health response'].entries()) {
        const input = { branch: `drill-${String(index)}`, base: 'main', title, head: String(index + 1).repeat(40), draft: false };
        const pull = await github(root, 'ensure', input);
        const again = await github(root, 'ensure', input);
        expect(again.number).toBe(pull.number);
        const request = { number: pull.number, commit: input.head };
        await sonar.waitForPullRequest(request);
        expect((await sonar.gate(request)).status).toBe(index < 2 ? 'ERROR' : 'OK');
        expect(await sonar.issues(request)).toHaveLength(index < 2 ? 1 : 0);
      }
      expect(JSON.parse(await readFile(join(root, 'pulls.json'), 'utf8'))).toHaveLength(3);
      expect(new Set(seen)).toEqual(new Set(['/api/project_analyses/search', '/api/project_pull_requests/list', '/api/measures/component', '/api/issues/search']));
    } finally { spy.mockRestore(); await server.close(); }
  });
}, 30_000);

it('runs recorded Tirion edits through the real bridge and corrects the second attempt', async () => {
  await withDirectory(async root => {
    const folder = join(root, 'working');
    await mkdir(join(folder, 'src'), { recursive: true });
    const file = 'src/router.mjs';
    const commit = 'a'.repeat(40);
    const first = 'export const health = 404;\nexport const trace = true;\n';
    const final = first.replace('trace = true', 'trace = false');
    await atomicJson(join(root, 'fixture.json'), { base: commit, recordings: [{ number: 103, commit, title: 'DRILL headers', outcome: 'ready', files: { [file]: final }, first: { [file]: first } }] });
    await writeFile(join(folder, file), 'export const health = 200;\nexport const trace = true;\n');
    for (const feedback of [null, { reason: 'A line of the change remains' }]) {
      const task = rewriteTask({ change: { title: 'DRILL headers', commit, pr: 103 }, brief: { mustGo: ['headers'], mustStay: ['router'], trap: 'remove both lines' },
        files: [file], conflict: null, feedback, commands: [], markerId: 'abcdefgh' });
      const started = performance.now();
      const result = await runTirion({ folder, task, sessionId: 'sess_aabb', edit: [file], timeoutMs: 10_000,
        command: process.execPath, commandArgs: ['--disable-warning=ExperimentalWarning', program, 'tirion', root], stateRoot: root, env: baseEnv(process.env), redact: createRedactor([]) });
      expect(result).toMatchObject({ kind: 'finished', sandboxDegraded: false, lingering: false, denials: [], usage: { run: { microDollars: 0 } } });
      expect(result.toolCalls).toHaveLength(1);
      expect(result.durationMs).toBeGreaterThan(0);
      expect(result.durationMs).toBeLessThanOrEqual(performance.now() - started);
      expect(await readFile(join(folder, file), 'utf8')).toBe(feedback === null ? first : final);
    }
  });
}, 30_000);
