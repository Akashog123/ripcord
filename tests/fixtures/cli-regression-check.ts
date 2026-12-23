import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

await import(new URL('./durable-loader.ts', import.meta.url).href);
const { baseEnv } = await import('../../src/process/run-process.js');
const { modelProbe } = await import('../../src/cli/model-probe.js');
const { loadConfig } = await import('../../src/config.js');
const prefix = ['--disable-warning=ExperimentalWarning', '--import', new URL('./durable-loader.ts', import.meta.url).href];
async function pipes(): Promise<void> {
  const cwd = await mkdtemp(join(tmpdir(), 'ripcord-pipe-'));
  const child = spawn(process.execPath, [...prefix, fileURLToPath(new URL('./cli-output-night.ts', import.meta.url)), cwd], {
    cwd, shell: false, env: baseEnv(process.env), stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.once('data', () => { child.stdout.destroy(); });
  child.stderr.once('data', () => { child.stderr.destroy(); });
  const timer = setTimeout(() => { child.kill('SIGKILL'); }, 30_000);
  try {
    const code = await new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
    assert.equal(code, 3);
    const log = await readFile(join(cwd, 'runs', 'night-shift.log'), 'utf8');
    assert.equal(log.match(/crew (?:first|second) line \d+/gu)?.length, 40);
    assert.ok(log.includes('Starting it again (1 of 5)'));
    console.log('PASS real closed stdout/stderr, restart, complete log and exit 3');
  } finally { clearTimeout(timer); child.kill('SIGKILL'); await rm(cwd, { recursive: true, force: true }); }
}
async function models(): Promise<void> {
  const requests: Record<string, unknown>[] = [];
  let status = 200;
  const server = createServer((request, response) => {
    if (request.url?.startsWith('/hang/')) return;
    let body = '';
    request.on('data', (chunk: Buffer) => { body += chunk.toString(); });
    request.on('end', () => {
      requests.push(JSON.parse(body) as Record<string, unknown>);
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(status === 200
        ? { id: 'probe', choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] }
        : { error: { message: `HTTP ${String(status)} private-fixture-key` } }));
    });
  });
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${String(address.port)}`;
    const source = { ...baseEnv(process.env), OMEGA_API_KEY: 'private-fixture-key' };
    const options = { entry: fileURLToPath(new URL('../../src/index.ts', import.meta.url)), prefix };
    for (status of [200, 401, 503]) {
      const config = loadConfig({ OMEGA_BASE_URL: url + '/v1', OMEGA_API_KEY: source.OMEGA_API_KEY }, '.');
      const attempt = modelProbe(config, process.cwd(), source, options);
      if (status === 200) await attempt;
      else await assert.rejects(attempt, (error: unknown) => error instanceof Error && error.message.includes(String(status)) && !error.message.includes('private-fixture-key'));
      const request = requests.at(-1);
      assert.equal(request?.model, 'gpt-6.1-terra');
      assert.equal(request.max_completion_tokens ?? request.max_tokens, 16);
      console.log(`PASS hidden model child HTTP ${String(status)}, 16 tokens and redaction`);
    }
    assert.equal(requests.length, 3);
    await assert.rejects(modelProbe(loadConfig({ OMEGA_BASE_URL: url + '/hang' }, '.'), process.cwd(), source, { ...options, timeoutMs: 3000 }), /time limit/u);
    console.log('PASS hidden model child hard time limit');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => { server.close(error => { if (error) reject(error); else resolve(); }); });
  }
}
await pipes();
await models();
