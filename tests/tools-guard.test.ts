import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseEnv, rawOutput, runProcess } from '../src/process/run-process.js';
import { temporary } from './helpers.js';

const guard = resolve('src/tirion/guard.mjs');
const event = (tool_name: string, tool_input: unknown): object => ({ hook_event_name: 'PreToolUse', tool_name, tool_input });
const cases: [string, object | string, boolean][] = [
  ['allowed edit', event('Edit', { file_path: 'b.js' }), true],
  ['wrong file', event('Edit', { file_path: 'a.js' }), false],
  ['resolved path', event('write_file', { path: 'sub/../b.js' }), true],
  ['traversal', event('Edit', { file_path: '../b.js' }), false],
  ['missing path', event('Edit', { content: 'oops' }), false],
  ['bad path alongside valid one', event('MultiEdit', { edits: [{ path: 'b.js' }, { path: 5 }] }), false],
  ['allowed patch', event('apply_patch', { patch: '*** Begin Patch\n*** Update File: b.js\n@@\n-a\n+b\n*** End Patch' }), true],
  ['two file patch', event('apply_patch', { patch: '--- a/b.js\n+++ b/b.js\n--- a/x.js\n+++ b/x.js' }), false],
  ['move destination', event('apply_patch', { patch: '*** Update File: b.js\n*** Move to: x.js' }), false],
  ['nested operations', event('apply_patch', { operations: [{ path: 'b.js' }, { path: '../escape' }] }), false],
  ['Edit patch', event('Edit', { patch: '*** Update File: ../escape' }), false],
  ['git read', event('shell', { command: 'git show abc' }), true],
  ['git diff', event('shell', { command: 'git diff --stat' }), true],
  ...['--all', '--branches', '--branches=main', '--remotes', '--remotes=origin', '--tags', '--tags=v1', '--glob=refs/*',
    '--glob-ignore-case', '--reflog', '-g', '-pg'].map((flag): [string, object, boolean] =>
    [`hidden git enumeration ${flag}`, event('shell', { command: `git log ${flag}` }), false]),
  ...['refs/ripcord', 'refs/ripcord/attempt', 'ripcord/undo-abc', 'refs/heads/ripcord/undo-abc', 'HEAD:ripcord/result',
    '--grep=ripcord/undo', ':(literal)ripcord/result', ':(top,literal)ripcord/result',
    ':(glob)ripcord/*', '--pathspec=:(literal)ripcord/result'].map((ref): [string, object, boolean] =>
    [`hidden git ref ${ref}`, event('shell', { command: `git show "${ref}"` }), false]),
  ['hidden file read', event('read_slice', { path: '.git/refs/ripcord/attempt' }), false],
  ['hidden search', event('shell', { command: 'rg result .git/refs/ripcord' }), false],
  ['ordinary rg glob', event('shell', { command: 'rg -g "*.ts" foo lib' }), true],
  ['ordinary git grep', event('shell', { command: 'git grep --all-match foo' }), true],
  ['ordinary literal pathspec', event('shell', { command: 'git log -- ":(literal)lib/file.ts"' }), true],
  ['ordinary top literal pathspec', event('shell', { command: 'git log -- ":(top,literal)lib/file.ts"' }), true],
  ['rg read', event('shell', { command: 'rg "hello world" .' }), true],
  ['test', event('shell', { command: 'node --test b.js' }), true],
  ['chained', event('shell', { command: 'git status && git push' }), false],
  ['pipe', event('shell', { command: 'git show abc | node -e x' }), false],
  ['node eval', event('shell', { command: 'node -e x' }), false],
  ['test traversal', event('shell', { command: 'node --test ../x' }), false],
  ['node option', event('shell', { command: 'node --test --import=evil b.js' }), false],
  ['push', event('shell', { command: 'git push' }), false],
  ['output', event('shell', { command: 'git diff --output=x' }), false],
  ['external diff', event('shell', { command: 'git diff --ext-diff' }), false],
  ['textconv', event('shell', { command: 'git show --textconv HEAD' }), false],
  ['pager', event('shell', { command: 'git grep -O hi' }), false],
  ['preprocessor', event('shell', { command: 'rg --pre=evil hi' }), false],
  ['outside read', event('read_slice', { path: '../secret' }), false],
  ['inside read', event('read_slice', { path: 'b.js', limit: 2000 }), true],
  ['diff context', event('diff_context', { paths: ['b.js'] }), true],
  ['diff outside', event('diff_context', { paths: ['../b.js'] }), false],
  ['read output', event('read_tool_output', { handle: 'known-output' }), true],
  ['task output', event('task_output', { task_id: 1 }), true],
  ['task list', event('task_list', {}), true],
  ['deferred list', event('invoke_deferred_tool', { name: 'list_dir', arguments: { path: 'test' } }), true],
  ['deferred outside', event('invoke_deferred_tool', { name: 'list_dir', arguments: { path: '../test' } }), false],
  ['deferred shell', event('invoke_deferred_tool', { name: 'shell', arguments: { command: 'git show abc' } }), true],
  ['deferred push', event('invoke_deferred_tool', { name: 'shell', arguments: { command: 'git push' } }), false],
  ['deferred edit', event('invoke_deferred_tool', { name: 'write_file', arguments: { path: 'b.js', content: 'new' } }), true],
  ['delegate', event('delegate', {}), false],
  ['task message', event('task_message', { task_id: 1, message: 'help' }), false],
  ['question', event('answer_question', {}), false],
  ['quoted rg pipe', event('shell', { command: 'rg "a|b" lib' }), true],
  ['quoted git grep', event('shell', { command: 'git log --grep="x|y"' }), true],
  ['quoted metacharacters', event('shell', { command: 'rg "a&b;c<d>e(f)" lib' }), true],
  ['unquoted metacharacters', event('shell', { command: 'rg a(b) lib' }), false],
  ['quoted dollar', event('shell', { command: 'rg "$HOME" lib' }), false],
  ['quoted percent', event('shell', { command: 'rg "%PATH%" lib' }), false],
  ['quoted bang', event('shell', { command: 'rg "!PATH!" lib' }), false],
  ['quoted backtick', event('shell', { command: 'rg "`whoami`" lib' }), false],
  ['quoted outside', event('shell', { command: 'rg "a|b" "../other"' }), false],
  ['unknown', event('send_message', {}), false],
  ['permission', { hook_event_name: 'PermissionRequest', tool_name: 'Read', tool_input: {} }, false],
  ['broken JSON', '{', false],
];

describe('Tirion guard', () => {
  it.each(cases)('%s', async (_name, input, allowed) => {
    const folder = await temporary();
    const localGuard = join(folder, 'guard.mjs');
    await copyFile(guard, localGuard);
    const policy = join(folder, 'policy.json');
    const log = join(folder, 'guard.jsonl');
    await writeFile(policy, JSON.stringify({ shell: 'posix', root: folder, edit: ['b.js'], log }));
    const result = await runProcess({ command: process.execPath, args: [localGuard], cwd: folder,
      env: baseEnv(process.env), timeoutMs: 3000, redact: rawOutput, input: typeof input === 'string' ? input : JSON.stringify(input) });
    expect(result.exitCode).toBe(0);
    expect(result.stdout === '').toBe(allowed);
    expect(await readFile(log, 'utf8')).toContain(`"decision":"${allowed ? 'allow' : 'deny'}"`);
    if (!allowed) expect(result.stdout).toMatch(/list|repository|malformed|Permission|payload/u);
  });

  it.each(['valid', 'missing', 'broken', 'invalid'])('ignores a more generous policy argument with a %s local policy', async state => {
    const folder = await temporary();
    const localGuard = join(folder, 'guard.mjs');
    await copyFile(guard, localGuard);
    const policy = { shell: 'posix', root: folder, edit: ['b.js'], log: join(folder, 'log') };
    const generous = join(folder, 'generous.json');
    await writeFile(generous, JSON.stringify({ ...policy, edit: ['a.js'] }));
    if (state !== 'missing') {
      let contents = '{}';
      if (state === 'valid') contents = JSON.stringify(policy);
      if (state === 'broken') contents = '{';
      await writeFile(join(folder, 'policy.json'), contents);
    }
    const result = await runProcess({ command: process.execPath, args: [localGuard, generous], cwd: folder,
      env: baseEnv(process.env), timeoutMs: 3000, redact: rawOutput,
      input: JSON.stringify(event('Edit', { file_path: 'a.js' })) });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ decision: 'deny' });
  });

  it('allows only the exact eslint program and in-repository file arguments', async () => {
    const folder = await temporary();
    const program = join(folder, 'node_modules', 'eslint', 'bin', 'eslint.js').replaceAll('\\', '/');
    const localGuard = join(folder, 'guard.mjs');
    await copyFile(guard, localGuard);
    const policy = join(folder, 'policy.json');
    await writeFile(policy, JSON.stringify({ shell: 'posix', root: folder, edit: ['a', 'b'], programs: [program], log: join(folder, 'log') }));
    const commands: [string, boolean][] = [[`node "${program}" .`, true], [`node "${program}" b.js`, true],
      [`node "${program}" ../outside`, false], ['node other/eslint.js .', false], [`node "${program}" --fix .`, false]];
    for (const [command, allowed] of commands) {
      const result = await runProcess({ command: process.execPath, args: [localGuard], cwd: folder,
        env: baseEnv(process.env), timeoutMs: 3000, redact: rawOutput, input: JSON.stringify(event('shell', { command })) });
      expect(result.stdout === '').toBe(allowed);
      if (!allowed) expect(result.stdout).toContain('This command is not on the list. These work:');
    }
    const denied = await runProcess({ command: process.execPath, args: [localGuard], cwd: folder,
      env: baseEnv(process.env), timeoutMs: 3000, redact: rawOutput, input: JSON.stringify(event('write_file', { path: 'c' })) });
    expect(denied.stdout).toContain('This file is not on the list. You may edit: a, b.');
  });

  it('compares Windows paths without case and accepts only the listed absolute path', async () => {
    const folder = await temporary();
    const localGuard = join(folder, 'guard.mjs');
    await copyFile(guard, localGuard);
    const policy = join(folder, 'policy.json');
    await writeFile(policy, JSON.stringify({ shell: 'posix', root: 'F:/example/repo', edit: ['b.js'], log: join(folder, 'log') }));
    const result = await runProcess({ command: process.execPath, args: [localGuard], cwd: folder,
      env: baseEnv(process.env), timeoutMs: 3000, redact: rawOutput,
      input: JSON.stringify(event('Edit', { file_path: 'f:\\EXAMPLE\\REPO\\B.JS' })) });
    expect(result.stdout).toBe('');
  });
});
