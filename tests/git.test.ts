import { chmod, readFile, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { expect, test } from 'vitest';
import { createGit, GitError } from '../src/git/git.js';
import { createRedactor } from '../src/redact.js';
import { baseEnv, rawOutput, runProcess } from '../src/process/run-process.js';
import { findProgram } from '../src/process/programs.js';
import { commit, repository, temporary } from './helpers.js';
import { verifyCheckout } from './verify-checkout.js';

test('pins metadata and worktree, resolves commits and preserves the surrounding repository', async () => {
  const outer = await temporary();
  const surrounding = await repository(outer);
  const path = join(outer, 'nested');
  const { git, sha } = await repository(path);
  expect(await git.resolveCommit('HEAD')).toBe(sha);
  await expect(git.resolveCommit('--help')).rejects.toBeInstanceOf(GitError);
  await writeFile(join(path, 'tracked.txt'), 'edited\n');
  await commit(git);
  expect(await surrounding.git.resolveCommit('HEAD')).toBe(surrounding.sha);
  expect(await surrounding.git.run(['diff', '--name-only', 'HEAD'])).toBe('');
});

test('checkout verification reads every tracked file despite cached skip flags and preserves the real index', async () => {
  const path = await temporary();
  const { git, sha } = await repository(path);
  const file = join(path, 'tracked.txt');
  await git.run(['update-index', '--assume-unchanged', '--skip-worktree', '--', 'tracked.txt']);
  const index = await readFile(join(path, '.git', 'index'));
  for (const content of ['changed\n', 'initial\nextra', '']) {
    await writeFile(file, content);
    expect(await git.run(['diff', sha, '--'])).toBe('');
    await expect(verifyCheckout(git, sha)).rejects.toThrow('Checkout contents differ');
  }
  await rm(file);
  await expect(verifyCheckout(git, sha)).rejects.toBeInstanceOf(GitError);
  await writeFile(file, 'initial\n');
  await expect(verifyCheckout(git, sha)).resolves.toBeUndefined();
  expect(await readFile(join(path, '.git', 'index'))).toEqual(index);
});

test('checkout verification handles literal UTF-8 paths and rejects bytes hidden by Git normalization', async () => {
  const path = await temporary();
  const { git } = await repository(path);
  const names = ['space name.txt', 'non-Latin-λ.txt'];
  if (process.platform !== 'win32') names.push('quote"tab\tline\nslash\\.txt');
  for (const name of names) await writeFile(join(path, name), name);
  await writeFile(join(path, '.gitattributes'), 'format.txt text\n');
  await writeFile(join(path, 'format.txt'), 'line\n');
  const sha = await commit(git);
  await expect(verifyCheckout(git, sha)).resolves.toBeUndefined();
  await writeFile(join(path, 'format.txt'), 'line\r\n');
  expect(await git.run(['diff', sha, '--', 'format.txt'])).toBe('');
  await expect(verifyCheckout(git, sha)).rejects.toThrow('Checkout contents differ');
});

test('Git errors redact each argument before serialization and standard error', async () => {
  const path = await temporary();
  await repository(path);
  const secret = 'private-"credential';
  const git = createGit({ gitDir: join(path, '.git'), workTree: path, redact: createRedactor([secret]) });
  let error: unknown;
  try { await git.resolveCommit(secret); } catch (failure) { error = failure; }
  expect(error).toBeInstanceOf(GitError);
  expect(String(error)).not.toContain('credential');
  expect(String(error)).toContain('[redacted]');
});

test('uses absolute program paths and isolated config and environment', async () => {
  const path = await temporary();
  const { sha } = await repository(path);
  const git = createGit({ gitDir: join(path, '.git'), workTree: path, redact: rawOutput,
    env: { ...baseEnv(process.env), SONAR_TOKEN: 'never-pass', NODE_TEST_CONTEXT: 'child-v8', GIT_DIR: 'wrong' },
    runner: async options => {
      expect(isAbsolute(options.command)).toBe(true);
      expect(options.args).toEqual(expect.arrayContaining(['--git-dir', join(path, '.git'), '--work-tree', path,
        'core.longpaths=true', 'core.autocrlf=false', 'core.fsmonitor=false', 'status.showUntrackedFiles=all', 'gc.auto=0']));
      expect(options.env).toMatchObject({ GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' });
      expect(options.env.SONAR_TOKEN).toBeUndefined();
      expect(options.env.NODE_TEST_CONTEXT).toBeUndefined();
      expect(options.env.GIT_DIR).toBeUndefined();
      return runProcess(options);
    } });
  expect(await git.resolveCommit('HEAD')).toBe(sha);
});

test('Git initializes with a portable null config and ignores inherited global configuration', async () => {
  const path = await temporary();
  const config = join(path, 'personal.gitconfig');
  await writeFile(config, '[user]\n\tname = Personal Name\n');
  const git = createGit({ gitDir: join(path, '.git'), workTree: path, redact: rawOutput,
    env: { ...baseEnv(process.env), GIT_CONFIG_GLOBAL: config },
    runner: options => {
      expect(options.env.GIT_CONFIG_GLOBAL).toBe('/dev/null');
      return runProcess(options);
    } });
  await git.run(['init', '--initial-branch=main']);
  expect(await git.run(['config', '--global', '--list'])).toBe('');
  await expect(git.run(['config', '--get', 'user.name'])).rejects.toBeInstanceOf(GitError);
});

test('a planted Git in cwd or a relative PATH entry is never selected', async () => {
  const path = await temporary();
  await repository(path);
  const fake = join(path, process.platform === 'win32' ? 'git.exe' : 'git');
  await writeFile(fake, 'not an executable program');
  await chmod(fake, 0o755);
  const env = baseEnv(process.env);
  const key = Object.keys(env).find(name => name.toUpperCase() === 'PATH') ?? 'PATH';
  env[key] = `.${process.platform === 'win32' ? ';' : ':'}${env[key] ?? ''}`;
  expect(findProgram('git', env)).not.toBe(fake);
  expect(isAbsolute(findProgram('git', env))).toBe(true);
  expect(() => findProgram('ripcord-program-that-does-not-exist', env)).toThrow('not found');
  expect(await createGit({ gitDir: join(path, '.git'), workTree: path, redact: rawOutput, env }).resolveCommit('HEAD')).toMatch(/^[a-f\d]{40,64}$/u);
});
