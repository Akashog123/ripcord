import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseEnv, rawOutput, runProcess } from '../src/process/run-process.js';
import { findProgram } from '../src/process/programs.js';
import { temporary } from './helpers.js';

const guard = resolve('src/tirion/guard.mjs');
const commands: [string, boolean, boolean][] = [
  ["git grep 'a|whoami'", false, true], ["rg 'a|sort' lib", false, true],
  ["git log -1 '&echo hacked>m2&'", false, true],
  [String.raw`git log -1 "\"&echo hacked>m3&rem "`, false, true],
  [String.raw`rg "a\"|whoami"`, false, true], ['git show HEAD^', false, true],
  ['git show HEAD~1', true, true], ['rg "a^b" lib', true, true],
  ['rg "a|b&c<d>e;f(g)" lib', true, true], ['rg a^b lib', false, true],
  ['rg a&whoami lib', false, false], ['rg a;whoami lib', false, false],
  ['git grep "-nOecho hacked >m4;:" a', false, false],
  ['git grep -nOecho a', false, false], ['git diff --output=x', false, false],
  ['rg --pre=whoami a', false, false], ['git log --unknown', false, false],
  ['git show ":/secret"', false, false], ['git log "HEAD^{/secret}"', false, false],
  ['git log -p -U3 -n 1 -Sneedle -Gpattern --oneline --no-patch', true, true],
  ['git diff -pU3 -M -C -w --stat --name-only --name-status --unified=4 --word-diff --ignore-all-space --function-context --cached', true, true],
  ['git blame -s -L 1,5:b.js -M -C -w b.js', true, true],
  ['git grep -nlciwFE -e needle --count --files-with-matches', true, true],
  ['git log --format=short --follow --reverse --max-count 2 -1 -- b.js', true, true],
  ['git status --porcelain', true, true],
  ['git log --pretty --output=example', false, false],
  ['git log --pretty --output ../w=1', false, false],
  ['git log --pretty --ext-diff', false, false], ['git log --format --output=x', false, false],
  ['rg -e "" --pre=node p.js', false, false], ['git grep -e "" -Oprogram x', false, false],
  ["rg -e '' --pre=node p.js", false, false], ["git grep -e '' -Oprogram x", false, false],
  ['rg -e --pre=node p.js', false, false], ['git grep -e -Oprogram x', false, false],
  ['git log --author --ext-diff', false, false],
  ['rg token x=a/../../../secret', false, false], ['rg token ../secret=name', false, false],
  ['rg token C:../secret', false, false], ['rg token F:Projects/other', false, false],
  ['rg -g C:../secret token', false, false], ['rg --glob=F:Projects/other token', false, false],
  ['rg token x=a/b.js', true, true], ['git log --pretty --stat', true, true],
  ['git log --format --stat', true, true], ['git log --pretty=short', true, true],
  ['rg\ttoken\tb.js', true, true], ['rg token\u00a0b.js', false, false],
  ['rg token\u000bb.js', false, false], ['rg "token\u00a0x" b.js', false, false],
  ['rg ""token b.js', false, true], ['rg token"" b.js', false, true],
  ['git show HEAD..ripcord/x', false, false], ['git show HEAD...ripcord/x', false, false],
  ['git show ^ripcord/x', false, false], ['git show refs/ripcord/x', false, false],
  ['git show HEAD..other/x', true, true], ['rg token my-ripcord/x', true, true],
  ['git show refs/ripcord', false, false], ['rg result .git/refs/ripcord', false, false],
  ['rg result ripcord', false, false], ['git show HEAD..ripcord', false, false],
  ['git show refs/ripcord-safe', true, true], ['rg result ripcord-safe', true, true],
  ['rg -g "*.ts" -t ts -A 1 -B 1 -C 2 --hidden --fixed-strings --ignore-case --line-number --max-count 3 --sort path needle', true, true],
];

async function check(shell: 'cmd' | 'posix', input: object, root?: string, tool_name = 'shell', programs: string[] = []): Promise<{ text: string; log: string }> {
  const folder = await temporary();
  const localGuard = join(folder, 'guard.mjs');
  await copyFile(guard, localGuard);
  const policy = join(folder, 'policy.json');
  const log = join(folder, 'log.jsonl');
  await writeFile(policy, JSON.stringify({ shell, root: root ?? folder, edit: ['b.js'], log, programs }));
  const result = await runProcess({ command: process.execPath, args: [localGuard], cwd: folder,
    env: baseEnv(process.env), timeoutMs: 3000, redact: rawOutput,
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, tool_input: input }) });
  expect(result.exitCode).toBe(0);
  return { text: result.stdout, log: await readFile(log, 'utf8') };
}

it('keeps an outside secret private when allowed commands run under a real sh', async context => {
  let sh: string;
  try { sh = findProgram('sh', process.env); }
  catch (error) {
    if (!(error instanceof Error) || error.message !== 'Required program was not found in PATH') throw error;
    context.skip('sh is not installed');
    return;
  }
  const parent = await temporary();
  const folder = join(parent, 'target');
  await mkdir(join(folder, '~'), { recursive: true });
  const secret = 'OUTSIDE_GUARD_SHELL_CANARY_04J';
  const inside = 'console.log("inside the target");\n';
  await Promise.all([
    writeFile(join(parent, 'secret.txt'), secret),
    writeFile(join(parent, 'secret.test.cjs'), 'console.log(require("node:fs").readFileSync(require("node:path").join(__dirname, "secret.txt"), "utf8"));\n'),
    writeFile(join(folder, '~', 'secret.test.cjs'), inside),
    writeFile(join(folder, 'inside.test.cjs'), inside),
  ]);
  const env = { ...baseEnv(process.env), HOME: parent.replaceAll('\\', '/') };
  const candidates: [string, boolean][] = [
    ['node --test ~/secret.test.cjs', false],
    ['node --test "~/secret.test.cjs"', true],
    ["node --test '~/secret.test.cjs'", true],
    ['node --test ./~/secret.test.cjs', true],
    ['node --test inside.test.cjs', true],
  ];
  for (const [command, allowed] of candidates) {
    const decision = await check('posix', { command }, folder);
    if (decision.text === '') {
      const result = await runProcess({ command: sh, args: ['-c', command], cwd: folder, env, timeoutMs: 10000, redact: rawOutput });
      expect(result.stdout + result.stderr).not.toContain(secret);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('inside the target');
    }
    expect(decision.text === '').toBe(allowed);
  }
}, 30000);

describe.each(['cmd', 'posix'] as const)('%s shell guard', shell => {
  it.each(commands)('parses %s according to its shell', async (command, cmd, posix) => {
    const result = await check(shell, { command });
    expect(result.text === '').toBe(shell === 'cmd' ? cmd : posix);
    if (shell === 'cmd' && !cmd && posix) expect(result.text).toContain('Use double quotes, and HEAD~1 instead of HEAD^');
  });

  it.each([
    ['rg TOP ~', true], ['rg TOP ~someone/file', true], ['rg TOP prefix=~someone', true],
    ['rg TOP prefix:~someone', true], ['git show HEAD:~someone', true], ['rg TOP\t~', true],
    ['rg a*b lib', true], ['rg a?b lib', true], ['rg a[bc] lib', true],
    ['rg {a,b} lib', false], ['rg a{b,c}d lib', false], ['rg --glob=*.js TOP lib', true],
  ] as const)('refuses unquoted POSIX expansion in %s without changing cmd', async (command, cmdAllowed) => {
    const result = await check(shell, { command });
    if (shell === 'posix') {
      expect(JSON.parse(result.text)).toEqual({ decision: 'deny', reason: 'The shell would expand this. Put a search pattern in single quotes.' });
    } else expect(result.text === '').toBe(cmdAllowed);
  });

  it.each([
    ['git log --glob=refs/*', '--glob'], ['git log --glob="refs/*"', '--glob'],
    ['git log --all a*b', '--all'], ['rg --pre=* TOP lib', '--pre'],
    ['rg --pre="*" TOP lib', '--pre'],
  ])('keeps the unlisted-option denial ahead of expansion for %s', async (command, flag) => {
    const result = await check(shell, { command });
    expect(JSON.parse(result.text)).toEqual({ decision: 'deny', reason: `This option is not on the list: ${flag}. Use a listed read-only option.` });
  });

  it.each([
    ["rg 'a.*b' lib", false], [String.raw`rg "x\\.y" lib`, true],
    ['rg "~*?[{" lib', true], ["rg '~*?[{' lib", false],
    ['rg -g "*.js" TOP lib', true], ["rg -g '*.js' TOP lib", false],
    ['rg --glob="*.js" TOP lib', true], ['git show HEAD~1:a.js', true],
    ['rg a~b lib', true], ['rg TOP ./~someone/file', true], ['rg TOP prefix=word~someone', true],
  ] as const)('keeps quoted patterns and literal tildes in %s', async (command, cmdAllowed) => {
    expect((await check(shell, { command })).text === '').toBe(shell === 'posix' || cmdAllowed);
  });

  it.each(["rg '$HOME' lib", 'rg "$HOME" lib', "rg '`whoami`' lib", 'rg "`whoami`" lib'])(
    'still refuses substitution syntax in %s', async command => {
      expect((await check(shell, { command })).text).not.toBe('');
    });

  it.each([
    ['sandbox_permissions', 'with_network', false], ['sandbox_permissions', 'require_escalated', false],
    ['sandbox_permissions', null, true], ['sandbox_permissions', 'use_default', true],
    ['sandbox_write_paths', ['outside'], false], ['sandbox_write_paths', [], true], ['sandbox_write_paths', null, true],
    ['surprise', true, false], ['run_in_background', false, true], ['justification', null, true],
  ] as const)('validates shell metadata %s=%j', async (key, value, allowed) => {
    const result = await check(shell, { command: 'git status', [key]: value });
    expect(result.text === '').toBe(allowed);
    if (key === 'surprise') expect(result.text).toContain('surprise');
  });

  it.each([
    'rg TOP --', 'git show --', 'git diff --', 'git log --', 'git blame --',
    'git status --', 'git grep TOP --', 'git ls-files --',
  ])('checks entire file names after the separator in %s', async prefix => {
    expect((await check(shell, { command: `${prefix} -x/../../y=a/../secret.txt a.js` })).text).not.toBe('');
    expect((await check(shell, { command: `${prefix} -- -x/../../y=a/../secret.txt` })).text).not.toBe('');
    expect((await check(shell, { command: `${prefix} -x/y=a/../safe.txt` })).text).toBe('');
    expect((await check(shell, { command: `${prefix} safe=name.txt` })).text).toBe('');
  });

  it('keeps node test file arguments literal and refuses options as file names', async () => {
    expect((await check(shell, { command: 'node --test -- -x/../../y=a/../secret.txt' })).text).not.toBe('');
    expect((await check(shell, { command: 'node --test ../secret=name.txt' })).text).not.toBe('');
    expect((await check(shell, { command: 'node --test safe=name.test.js' })).text).toBe('');
    expect((await check(shell, { command: 'node --test F:Projects/other.test.js' })).text).not.toBe('');
  });

  it('keeps listed eslint file arguments literal', async () => {
    const folder = await temporary();
    const program = join(folder, 'eslint.js').replaceAll('\\', '/');
    const run = (args: string): Promise<{ text: string; log: string }> => check(shell, { command: `node "${program}" ${args}` }, folder, 'shell', [program]);
    expect((await run('-- -x/../../y=a/../secret.txt')).text).not.toBe('');
    expect((await run('../secret=name.js')).text).not.toBe('');
    expect((await run('F:Projects/other.js')).text).not.toBe('');
    expect((await run('safe=name.js')).text).toBe('');
  });

  it('checks paths relative to workdir after the separator', async () => {
    const folder = await temporary();
    await mkdir(join(folder, 'sub'));
    expect((await check(shell, { command: 'rg TOP -- ../safe=name.txt', workdir: 'sub' }, folder)).text).toBe('');
    expect((await check(shell, { command: 'rg TOP -- -x/../../../y=a/../secret.txt', workdir: 'sub' }, folder)).text).not.toBe('');
  });

  it('resolves arguments relative to workdir and logs the refused call', async () => {
    const folder = await temporary();
    await mkdir(join(folder, 'sub'));
    const inside = await check(shell, { command: 'rg needle ../b.js', workdir: 'sub' }, folder);
    expect(inside.text).toBe('');
    const outside = await check(shell, { command: 'rg needle ../../secret', workdir: 'sub' }, folder);
    expect(outside.text).not.toBe('');
    expect(JSON.parse(outside.log)).toMatchObject({ command: 'rg needle ../../secret', workdir: 'sub', decision: 'deny' });
    expect((await check(shell, { command: 'git status', workdir: '..' }, folder)).text).not.toBe('');
  });

  it.each([
    ['grep', '/^refs/', true], ['grep', String.raw`/^\d+$/`, true], ['search', '/api/users', true],
    ['glob', 'C:/Users/**/*.env', false], ['glob', '../**', false], ['glob', '**/*.ts', true],
  ] as const)('checks %s pattern %s according to the tool', async (tool, pattern, allowed) => {
    expect((await check(shell, { pattern }, undefined, tool)).text === '').toBe(allowed);
  });

  it.each(['grep', 'search'])('still checks the real path fields of %s', async tool => {
    expect((await check(shell, { pattern: '/^refs/', path: '..' }, undefined, tool)).text).not.toBe('');
    expect((await check(shell, { pattern: '/^refs/', path: '.' }, undefined, tool)).text).toBe('');
  });

  it('allows a checkout below a directory named ripcord, but not its hidden result', async () => {
    const folder = join(await temporary(), 'ripcord', 'checkout');
    await mkdir(folder, { recursive: true });
    expect((await check(shell, { path: join(folder, 'b.js') }, folder, 'write_file')).text).toBe('');
    expect((await check(shell, { path: join(folder, 'ripcord', 'result') }, folder, 'read_slice')).text).not.toBe('');
    expect((await check(shell, { command: `rg needle "${folder.replaceAll('\\', '/')}"` }, folder)).text).toBe('');
  });

  it.each(['ripcord', '.git/refs/ripcord', 'refs/ripcord'])('refuses reading the hidden directory itself: %s', async path => {
    expect((await check(shell, { path }, undefined, 'read_slice')).text).not.toBe('');
  });

  it('names an unknown option, including one hidden in a short-option group', async () => {
    expect((await check(shell, { command: 'git grep -nOecho needle' })).text).toContain('-O');
    expect((await check(shell, { command: 'rg --unknown needle' })).text).toContain('--unknown');
  });
});
