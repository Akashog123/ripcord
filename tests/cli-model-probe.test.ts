import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { modelProbe, modelProbeEnvironment } from '../src/cli/model-probe.js';
import { baseEnv, type ProcessResult, type runProcess } from '../src/process/run-process.js';

const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const prefix = ['--disable-warning=ExperimentalWarning', '--import', new URL('./fixtures/durable-loader.ts', import.meta.url).href];
const success: ProcessResult = { exitCode: 0, signal: null, stdout: '', stderr: '', timedOut: false, aborted: false, truncated: false, lingering: false, durationMs: 1 };
it('uses a bounded hidden child, not Omega in the supervisor, with only the selected model credentials', async () => {
  const source = { ...baseEnv(process.env), OPENAI_API_KEY: 'model-key', GH_TOKEN: 'github-key', SONAR_TOKEN: 'sonar-key',
    ANTHROPIC_API_KEY: 'other-key', ANTHROPIC_BASE_URL: 'https://other.invalid', NODE_OPTIONS: '--inspect' };
  const config = loadConfig({}, process.cwd());
  const run = vi.fn<typeof runProcess>(() => Promise.resolve(success));
  await modelProbe(config, process.cwd(), source, { run });
  expect(run).toHaveBeenCalledOnce();
  const input = run.mock.calls[0]?.[0];
  expect(input).toMatchObject({ command: process.execPath, cwd: process.cwd(), timeoutMs: 35_000 });
  expect(input?.args.at(-1)).toBe('_model-probe');
  expect(input?.env).toEqual({ ...baseEnv(source), OMEGA_MODEL: config.omegaModel, OPENAI_API_KEY: 'model-key' });
  expect(input?.redact('github-key model-key')).toBe('[redacted] [redacted]');
  expect(modelProbeEnvironment(loadConfig({ OMEGA_API_KEY: 'explicit' }, '.'), source)).not.toHaveProperty('OPENAI_API_KEY');
});
it.each([
  { ...success, timedOut: true }, { ...success, aborted: true }, { ...success, lingering: true },
  { ...success, truncated: true }, { ...success, spawnError: new Error('spawn failed') },
  { ...success, exitCode: 1, stderr: 'HTTP 401 secret-key' },
])('rejects incomplete or failed children without leaking keys: %j', async result => {
  const run = vi.fn<typeof runProcess>(() => Promise.resolve(result));
  const attempt = modelProbe(loadConfig({}, '.'), '.', { OMEGA_API_KEY: 'secret-key' }, { run });
  await expect(attempt).rejects.toThrow();
  await expect(attempt).rejects.not.toThrow('secret-key');
});
it.each([200, 401, 503])('runs the real hidden child against a local model returning %s', async status => {
  const requests: Record<string, unknown>[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => { body += chunk.toString(); });
    request.on('end', () => {
      requests.push(JSON.parse(body) as Record<string, unknown>);
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(status === 200
        ? { id: 'probe', choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] }
        : { error: { message: `HTTP ${String(status)} secret-key` } }));
    });
  });
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing server port');
    const config = loadConfig({ OMEGA_BASE_URL: `http://127.0.0.1:${String(address.port)}/v1`, OMEGA_API_KEY: 'secret-key' }, '.');
    const attempt = modelProbe(config, process.cwd(), { ...baseEnv(process.env), OMEGA_API_KEY: 'secret-key' }, { entry, prefix });
    if (status === 200) await expect(attempt).resolves.toBeUndefined();
    else { await expect(attempt).rejects.toThrow(String(status)); await expect(attempt).rejects.not.toThrow('secret-key'); }
    expect(requests).toHaveLength(1);
    expect(requests[0]?.model).toBe('gpt-6.1-terra');
    expect(requests[0]?.max_completion_tokens ?? requests[0]?.max_tokens).toBe(16);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => { server.close(error => { if (error) reject(error); else resolve(); }); });
  }
}, 60_000);
