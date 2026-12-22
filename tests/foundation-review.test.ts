import { expect, test } from 'vitest';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createGit, GitError } from '../src/git/git.js';
import { checkUrl } from '../src/git/hub-files.js';
import { BoundedOutput } from '../src/process/output.js';
import { runProcess } from '../src/process/run-process.js';
import { createRedactor } from '../src/redact.js';
import { temporary } from './helpers.js';

test('every cut in an unknown Authorization Bearer value drops the partial credential', () => {
  const line = 'Authorization: Bearer ' + 'Q'.repeat(42) + ' END';
  for (let cut = 0; cut <= line.length; cut++) {
    const tail = line.slice(cut) + '\nSAFE';
    const limit = tail.length * 2 + Buffer.byteLength('\n[... output truncated ...]\n');
    const output = new BoundedOutput(limit);
    output.append(Buffer.from('BEGIN\n' + 'x'.repeat(limit * 2) + line + '\nSAFE'));
    const safe = createRedactor([])(output.redactableText());
    expect(safe).not.toContain('Q');
    expect(safe).toContain('SAFE');
    expect(output.truncated).toBe(true);
  }
});

test.each(['https://private:credential@[broken', 'https://', 'scheme://[bad'])('malformed URL is refused without echoing it: %s', value => {
  expect(() => { checkUrl(value); }).toThrow(/^Repository URL is invalid\.$/u);
});

test.each(['../local/repository', 'C:\\local\\repository', '/local/repository', 'host:repository'])('local repository path stays allowed: %s', value => {
  expect(() => { checkUrl(value); }).not.toThrow();
});

test.each(['plain', 'path-with-Q'])('Git keeps stdout as raw data while cutting and redacting stderr independently (%s)', async name => {
  const path = join(await temporary(), name);
  await mkdir(path);
  const value = 'Authorization: Bearer ' + 'Q'.repeat(42);
  const git = createGit({ gitDir: join(path, '.git'), redact: createRedactor([]), runner: options => runProcess({ ...options,
    command: process.execPath, maxOutputBytes: 128,
    args: ['-e', `process.stdout.write(${JSON.stringify(value)});process.stderr.write('BEGIN '+ 'x'.repeat(1000)+${JSON.stringify(value)}+'\\nEND');process.exitCode=1`],
  }) });
  let error: unknown;
  try { await git.run(['status']); } catch (failure) { error = failure; }
  expect(error).toBeInstanceOf(GitError);
  if (!(error instanceof GitError)) throw new Error('Expected a GitError');
  // Command paths can legitimately contain Q; a single Q in stderr is a token fragment.
  expect(error.command).toContain(JSON.stringify(join(path, '.git')));
  expect(error.stderr).not.toContain('Q');
  expect(String(error)).not.toContain('Q'.repeat(42));
  expect(error.stderr).toContain('output truncated');
  expect(String(error)).toContain('output truncated');
  const raw = createGit({ gitDir: join(path, '.git'), redact: createRedactor([]), runner: options => runProcess({ ...options,
    command: process.execPath, args: ['-e', `process.stdout.write(${JSON.stringify(value)})`],
  }) });
  expect(await raw.run(['data'])).toBe(value);
});
