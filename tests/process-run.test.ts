import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { baseEnv, rawOutput, runProcess, type RunProcessOptions } from '../src/process/run-process.js';
import { createRedactor } from '../src/redact.js';
import { findProgram } from '../src/process/programs.js';
import { terminateProcessTree } from '../src/process/tree.js';

let cwd: string;

beforeEach(async () => {
  const root = join(process.cwd(), '.ripcord', 'test-tmp');
  await mkdir(root, { recursive: true });
  cwd = await mkdtemp(join(root, 'process-run-'));
});

afterEach(async () => { await rm(cwd, { recursive: true, force: true }); });

function nodeOptions(code: string, extra: Partial<RunProcessOptions> = {}): RunProcessOptions {
  return {
    command: process.execPath, args: ['-e', code], cwd,
    env: baseEnv(process.env), timeoutMs: 10_000, redact: rawOutput, ...extra,
  };
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return false;
    throw error;
  }
}

async function expectGone(pid: number): Promise<void> {
  for (let attempt = 0; attempt < 40 && isAlive(pid); attempt++) await delay(50);
  expect(isAlive(pid)).toBe(false);
}

describe('runProcess', () => {
  it('captures both streams and a nonzero exit without throwing', async () => {
    const result = await runProcess(nodeOptions("process.stdout.write('out'); process.stderr.write('err'); process.exitCode = 7"));
    expect(result).toMatchObject({ exitCode: 7, signal: null, stdout: 'out', stderr: 'err', timedOut: false, aborted: false, truncated: false });
    expect(result.spawnError).toBeUndefined();
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('reports a missing executable as a result', async () => {
    const result = await runProcess(nodeOptions('', { command: join(cwd, 'missing-program') }));
    expect(result.exitCode).toBeNull();
    expect(result.spawnError).toBeInstanceOf(Error);
    expect(result.timedOut).toBe(false);
  });

  it('reports an invalid working directory as a result', async () => {
    const result = await runProcess(nodeOptions('', { cwd: join(cwd, 'absent') }));
    expect(result.exitCode).toBeNull();
    expect(result.spawnError).toBeInstanceOf(Error);
  });

  it('passes stdin and ends it, including buffer input', async () => {
    const code = "process.stdin.on('data', b => process.stdout.write(b)); process.stdin.on('end', () => process.stderr.write('ended'))";
    const result = await runProcess(nodeOptions(code, { input: Buffer.from('hello\n世界') }));
    expect(result).toMatchObject({ exitCode: 0, stdout: 'hello\n世界', stderr: 'ended' });
  });

  it('ends stdin even when no input was supplied', async () => {
    const result = await runProcess(nodeOptions("process.stdin.resume(); process.stdin.on('end', () => process.stdout.write('done'))"));
    expect(result.stdout).toBe('done');
    expect(result.exitCode).toBe(0);
  });

  it('does not crash when a child exits without reading large input', async () => {
    const result = await runProcess(nodeOptions('process.exit(0)', { input: Buffer.alloc(2 * 1024 * 1024) }));
    expect(result.exitCode).toBe(0);
    expect(result.spawnError).toBeUndefined();
  });

  it('preserves a nonzero exit when the child closes stdin before a large write finishes', async () => {
    const result = await runProcess(nodeOptions('process.stdin.destroy();setTimeout(()=>process.exit(7),100)', {
      input: Buffer.alloc(2 * 1024 * 1024),
    }));
    expect(result.exitCode).toBe(7);
    expect(result.spawnError).toBeUndefined();
    expect(result.lingering).toBe(false);
  });

  it('passes arguments literally instead of invoking a shell', async () => {
    const args = ['spaces here', 'a&b', '$(echo unsafe)', 'a|b', '"quoted"'];
    const result = await runProcess(nodeOptions('process.stdout.write(JSON.stringify(process.argv.slice(1)))', {
      args: ['-e', 'process.stdout.write(JSON.stringify(process.argv.slice(1)))', ...args],
    }));
    expect(JSON.parse(result.stdout)).toEqual(args);
  });

  it('uses the exact supplied environment, without inheriting parent variables', async () => {
    const name = `NW_PRIVATE_${randomUUID().replaceAll('-', '')}`;
    process.env[name] = 'must-not-leak';
    try {
      const code = `process.stdout.write(JSON.stringify({value:process.env[${JSON.stringify(name)}],explicit:process.env.EXPLICIT}))`;
      const result = await runProcess(nodeOptions(code, { env: { EXPLICIT: 'yes' } }));
      expect(JSON.parse(result.stdout)).toEqual({ explicit: 'yes' });
    } finally {
      Reflect.deleteProperty(process.env, name);
    }
  });

  it('redacts both streams and complete lines without leaking callback errors', async () => {
    const secret = 'fixture-process-secret';
    const lines: string[] = [];
    const result = await runProcess(nodeOptions(`process.stdout.write(${JSON.stringify(secret + '\npartial')});process.stderr.write(${JSON.stringify(secret)})`, {
      redact: createRedactor([secret]), onLine: line => { lines.push(line); throw new Error(secret); },
    }));
    expect(lines).toEqual(['[redacted]']);
    expect(result.stdout).toBe('[redacted]\npartial');
    expect(result.stderr).toBe('[redacted]');
    expect(result.spawnError?.message).toBe('[redacted]');
  });

  it('redacts spawn errors and suppresses inherited coverage', async () => {
    const secret = 'fixture-private-executable';
    const result = await runProcess(nodeOptions('', { command: join(cwd, secret), redact: createRedactor([secret]) }));
    expect(result.spawnError?.message).not.toContain(secret);
    const coverage = await runProcess(nodeOptions("process.stdout.write(String(process.env.NODE_V8_COVERAGE))"));
    expect(coverage.stdout).toBe('');
  });

  it('honors cwd', async () => {
    const result = await runProcess(nodeOptions('process.stdout.write(process.cwd())'));
    expect(result.stdout).toBe(cwd);
  });

  it('keeps the start and end of each capped stream and marks the cut', async () => {
    const code = "process.stdout.write('START'+'x'.repeat(50000)+'END');process.stderr.write('FIRST'+'y'.repeat(50000)+'LAST')";
    const result = await runProcess(nodeOptions(code, { maxOutputBytes: 128 }));
    expect(result.truncated).toBe(true);
    expect(result.stdout).toMatch(/^START.*output truncated.*END$/s);
    expect(result.stderr).toMatch(/^FIRST.*output truncated.*LAST$/s);
    expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(128);
    expect(Buffer.byteLength(result.stderr)).toBeLessThanOrEqual(128);
  });

  it('caps repeated chunks without losing the final bytes', async () => {
    const code = "for(let i=0;i<100;i++)process.stdout.write('x'.repeat(4096));process.stdout.write('THE END')";
    const result = await runProcess(nodeOptions(code, { maxOutputBytes: 129 }));
    expect(result.stdout.endsWith('THE END')).toBe(true);
    expect(Buffer.byteLength(result.stdout)).toBe(129);
    expect(result.truncated).toBe(true);
  });

  it('does not mark output exactly at the limit as truncated', async () => {
    const result = await runProcess(nodeOptions("process.stdout.write('a'.repeat(128))", { maxOutputBytes: 128 }));
    expect(result.stdout).toBe('a'.repeat(128));
    expect(result.truncated).toBe(false);
  });

  it.each([0, 1, 8, 25])('enforces a tiny %i-byte output limit', async (limit) => {
    const result = await runProcess(nodeOptions("process.stdout.write('a'.repeat(1024))", { maxOutputBytes: limit }));
    expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(limit);
    expect(result.truncated).toBe(true);
  });

  it('bounds invalid UTF-8 output after decoding', async () => {
    const result = await runProcess(nodeOptions('process.stdout.write(Buffer.alloc(500,255))', { maxOutputBytes: 100 }));
    expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(100);
    expect(result.truncated).toBe(true);
  });

  it('uses a 4 MiB default cap independently on stdout and stderr', async () => {
    const code = "process.stdout.write('s'.repeat(4*1024*1024+100));process.stderr.write('e'.repeat(4*1024*1024))";
    const result = await runProcess(nodeOptions(code));
    expect(Buffer.byteLength(result.stdout)).toBe(4 * 1024 * 1024);
    expect(Buffer.byteLength(result.stderr)).toBe(4 * 1024 * 1024);
    expect(result.stdout).toContain('output truncated');
    expect(result.stderr).not.toContain('output truncated');
  });

  it('returns immediately for an already aborted signal without spawning', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await runProcess(nodeOptions('', { signal: controller.signal, command: join(cwd, 'missing') }));
    expect(result).toMatchObject({ exitCode: null, aborted: true, timedOut: false, stdout: '' });
    expect(result.spawnError).toBeUndefined();
  });

  it('aborts a running child and waits for it to exit', async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => { controller.abort(); }, 300);
    try {
      const result = await runProcess(nodeOptions('setInterval(()=>{},1000)', { signal: controller.signal }));
      expect(result.aborted).toBe(true);
      expect(result.timedOut).toBe(false);
      expect(result.exitCode).not.toBe(0);
    } finally {
      clearTimeout(timer);
    }
  });

  it('times out and ends a grandchild, even when its parent ignores SIGTERM', async () => {
    const pidFile = join(cwd, 'grandchild.json');
    const script = join(cwd, 'grandchild.cjs');
    await writeFile(script, `require('node:fs').writeFileSync(${JSON.stringify(pidFile)},JSON.stringify({grandchild:process.pid,middle:process.ppid}));setInterval(()=>{},1000)`);
    const windows = process.platform === 'win32';
    const shell = findProgram(windows ? 'cmd' : 'sh', baseEnv(process.env));
    const args = windows ? ['/d', '/s', '/c', `""${process.execPath}" "${script}""`]
      : ['-c', '"$1" "$2" & wait', 'ripcord', process.execPath, script];
    const code = [
      "const {spawn}=require('node:child_process');process.on('SIGTERM',()=>{});",
      `spawn(${JSON.stringify(shell)},${JSON.stringify(args)},{env:process.env,shell:false,windowsVerbatimArguments:${String(windows)},stdio:'ignore'});`,
      'setInterval(()=>{},1000);',
    ].join('');
    const result = await runProcess(nodeOptions(code, { timeoutMs: 1_500 }));
    const pids: unknown = JSON.parse(await readFile(pidFile, 'utf8'));
    if (typeof pids !== 'object' || pids === null || !('grandchild' in pids) || typeof pids.grandchild !== 'number') {
      throw new Error('Missing grandchild pid');
    }
    const grandchild = pids.grandchild;
    try {
      expect(result.timedOut).toBe(true);
      expect(result.aborted).toBe(false);
      await expectGone(grandchild);
    } finally {
      if (isAlive(grandchild)) await terminateProcessTree(grandchild);
    }
  });
});

describe('baseEnv', () => {
  it('allowlists startup variables case-insensitively and preserves their values', () => {
    const input = { Path: 'bin', systemroot: 'system', ComSpec: 'cmd', PATHEXT: '.EXE', TMPDIR: 'tmp', HOME: 'home', LANG: 'C', TZ: 'UTC' };
    expect(baseEnv(input)).toEqual(input);
  });

  it('never forwards secrets, test context, Node hooks, npm config or arbitrary variables', () => {
    const input = {
      PATH: 'bin', SONAR_TOKEN: 'secret', api_key: 'secret', SECRET: 'secret', PASSWORD: 'secret',
      HOME_TOKEN: 'secret', NODE_TEST_CONTEXT: 'child-v8', node_options: '--import evil',
      VITEST: 'true', vitest_worker_id: '2', npm_config_registry: 'unsafe', NPM_CONFIG_PREFIX: 'unsafe',
      CUSTOM: 'private', UNDEFINED: undefined,
    };
    expect(baseEnv(input)).toEqual({ PATH: 'bin' });
    expect(input.NODE_TEST_CONTEXT).toBe('child-v8');
  });
});
