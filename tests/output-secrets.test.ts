import { expect, test } from 'vitest';
import { createRedactor } from '../src/redact.js';
import { BoundedOutput } from '../src/process/output.js';
import { baseEnv, runProcess } from '../src/process/run-process.js';

const secret = 'private-fragment-'.repeat(6);

test('multiline secrets hide individual long lines and URLs with empty usernames', () => {
  const redact = createRedactor(['first-private-line\nsecond-private-line\r\nshort']);
  expect(redact('first-private-line second-private-line short')).toBe('[redacted] [redacted] short');
  expect(redact('https://:password@host/path')).toBe('https://[redacted]@host/path');
});

test('redactable output removes token fragments at the real cut, not an embedded marker', () => {
  const output = new BoundedOutput(200);
  output.append(Buffer.from('BEGIN \n[... output truncated ...]\n ' + secret + ' ' + 'x'.repeat(1000) + ' ' + secret + '\nEND'));
  const safe = createRedactor([secret])(output.redactableText());
  expect(safe).toContain('BEGIN');
  expect(safe).toContain('END');
  expect(safe).not.toContain('private');
  expect(safe).not.toContain('fragment');
});

test('cut streams and cut line callbacks do not leak either end of a secret', async () => {
  const text = 'BEGIN ' + secret + ' ' + 'x'.repeat(1000) + ' ' + secret + '\nEND\n';
  const lines: string[] = [];
  const result = await runProcess({ command: process.execPath,
    args: ['-e', `process.stdout.write(${JSON.stringify(text)});process.stderr.write(${JSON.stringify(text)})`],
    cwd: process.cwd(), env: baseEnv(process.env), timeoutMs: 5_000, maxOutputBytes: 128,
    redact: createRedactor([secret]), onLine: line => { lines.push(line); } });
  expect(result.exitCode).toBe(0);
  expect(result.truncated).toBe(true);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatch(/^BEGIN.*output truncated.*$/su);
  expect(lines[1]).toBe('END');
  for (const output of [result.stdout, result.stderr]) {
    expect(output).toMatch(/^BEGIN.*output truncated.*END\s*$/su);
  }
  for (const output of [result.stdout, result.stderr, ...lines]) {
    expect(output).not.toContain('private');
    expect(output).not.toContain('fragment');
  }
});

test('a cut with no safe line boundary drops the partial line even beyond 4096 characters', () => {
  const output = new BoundedOutput(20_000);
  output.append(Buffer.from('a'.repeat(40_000)));
  expect(output.redactableText()).toBe('\n[... output truncated ...]\n');
});
