import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { protectOutput } from '../src/cli/output-pipes.js';
import { baseEnv } from '../src/process/run-process.js';
import { withDirectory } from './fixtures/repo.js';

it.each(['EPIPE', 'EOF', 'ECONNRESET', 'ERR_STREAM_DESTROYED'])('stops only the failed output stream for %s', code => {
  const writes: string[] = [];
  const stream = new Writable({ write(chunk: Buffer, _encoding, done) { writes.push(chunk.toString()); done(); } });
  protectOutput(stream);
  stream.write('before');
  stream.emit('error', Object.assign(new Error('closed reader'), { code }));
  stream.write('after');
  expect(writes).toEqual(['before']);
});
it('passes unrelated output failures on', () => {
  const stream = new Writable({ write(_chunk, _encoding, done) { done(); } });
  protectOutput(stream);
  const error = Object.assign(new Error('disk failure'), { code: 'EIO' });
  expect(() => stream.emit('error', error)).toThrow(error);
});
it('keeps both real crews and their supervisor alive after readers close, preserving the log and exit code', async () => {
  await withDirectory(async cwd => {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', new URL('./fixtures/durable-loader.ts', import.meta.url).href,
      fileURLToPath(new URL('./fixtures/cli-output-night.ts', import.meta.url)), cwd], {
      cwd, env: baseEnv(process.env), shell: false, stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.once('data', () => { child.stdout.destroy(); });
    child.stderr.once('data', () => { child.stderr.destroy(); });
    const timer = setTimeout(() => { child.kill('SIGKILL'); }, 30_000);
    try {
      const code = await new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
      expect(code).toBe(3);
      const log = await readFile(join(cwd, 'runs', 'night-shift.log'), 'utf8');
      expect(log.match(/crew (?:first|second) line \d+/gu)).toHaveLength(40);
      expect(log).toContain('Starting it again (1 of 5)');
      expect(log).toContain('crew second line 19');
    } finally { clearTimeout(timer); child.kill('SIGKILL'); }
  });
}, 40_000);
