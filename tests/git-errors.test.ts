import { tmpdir } from 'node:os';
import { join, parse, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { createGit, GitError } from '../src/git/git.js';
import { rawOutput, type ProcessResult } from '../src/process/run-process.js';

it.each([
  { exitCode: 128, state: {}, ending: 'failed (exit 128)' },
  { exitCode: null, state: {}, ending: 'did not start' },
  { exitCode: 1, state: { timedOut: true }, ending: 'timed out' },
  { exitCode: null, state: { aborted: true }, ending: 'was stopped' },
])('describes only the Git subcommand, ending and last nonempty stderr line: $ending', ({ exitCode, state, ending }) => {
  const command = 'git push --force-with-lease origin private-branch';
  const stderr = 'an earlier diagnostic\n\nfatal: the remote refused it\n  \n';
  const error = new GitError(command, stderr, exitCode, state);
  expect(error.message).toBe(`Git push ${ending}: fatal: the remote refused it`);
  expect(error.command).toBe(command);
  expect(error.stderr).toBe(stderr);
  expect(error.exitCode).toBe(exitCode);
});

it('shows the cause of an index.lock failure instead of its final advice', () => {
  const gitDir = join(tmpdir(), 'private-repository', '.git');
  const stderr = `fatal: Unable to create '${join(gitDir, 'index.lock')}': File exists.\n\nAnother git process seems to be running in this repository.\nhint: close your editor\nremove the file manually to continue.\n`;
  const error = new GitError('git reset --hard', stderr, 128, { gitDir });
  expect(error.message).toContain('fatal: Unable to create');
  expect(error.message).toContain('File exists.');
  expect(error.message).not.toContain('remove the file manually');
  expect(error.message).not.toContain(gitDir);
  expect(error.stderr).toBe(stderr);
});

it('prefers the remote refusal, skips generic push errors and caps the anonymized diagnostic', () => {
  const cause = 'remote: error: GH013: Repository rule violations found';
  const stderr = `error: failed to push some refs\nfatal: push refused\n${cause}\nremote: error: later detail\nhint: visit the repository\nadvice at the end`;
  expect(new GitError('git push', stderr, 1).message).toBe(`Git push failed (exit 1): ${cause}`);
  expect(new GitError('git push', 'error: failed to push some refs\nerror: specific cause\nhint: advice', 1).message)
    .toContain('error: specific cause');
  const gitDir = join(tmpdir(), 'repository-with-a-long-path', '.git');
  const long = `fatal: ${gitDir}: ${'x'.repeat(400)}`;
  expect(new GitError('git reset', long, 1, { gitDir }).message)
    .toBe(`Git reset failed (exit 1): ${('fatal: the repository: ' + 'x'.repeat(400)).slice(0, 300)}`);
});

it('replaces only complete folders and includes the macOS private prefix', () => {
  const gitDir = join(parse(resolve('hub.git')).root, 'work', 'ripcord');
  const sibling = gitDir + '-old';
  const error = new GitError('git reset', `fatal: '${sibling}', '${join(gitDir, 'index.lock')}'`, 1, { gitDir });
  expect(error.message).not.toContain('the repository-old');
  expect(error.message).toContain('ripcord-old');
  expect(error.message).toContain('the repository');
  if (process.platform !== 'win32') {
    expect(new GitError('git reset', "fatal: '/private/work/ripcord/index.lock'", 1, { gitDir: '/work/ripcord' }).message)
      .toBe("Git reset failed (exit 1): fatal: 'the repository/index.lock'");
  }
});

it.each([false, true])('keeps a truncation notice without earlier diagnostics or command arguments, flagged=%s', truncated => {
  const stderr = 'earlier diagnostic\n[... output truncated ...]\nEND\n';
  const error = new GitError('git status --private-argument', stderr, 1, { truncated });
  expect(String(error)).toContain('output truncated');
  expect(error.message).toContain('END');
  expect(error.message).not.toContain('earlier diagnostic');
  expect(error.message).not.toContain('--private-argument');
  expect(error.stderr).toBe(stderr);
});

it('keeps a redaction notice without restoring the serialized command to the message', () => {
  const command = 'git rev-parse --verify "[redacted]"';
  const error = new GitError(command, 'fatal: Needed a single revision', 128);
  expect(String(error)).toContain('[redacted]');
  expect(error.message).not.toContain('--verify');
  expect(error.message).toContain('fatal: Needed a single revision');
  expect(error.command).toBe(command);
});

it.each([false, true])('anonymizes a crew folder next to hub.git, with Windows case changes=%s', changeCase => {
  const workspace = join(tmpdir(), 'operator.[private]');
  const gitDir = join(workspace, 'hub.git');
  const crew = join(workspace, 'crew-1');
  const shown = (path: string): string => changeCase && process.platform === 'win32' ? path.toUpperCase() : path;
  const stderr = `fatal: cannot create ${shown(crew)} or read ${shown(join(gitDir, 'index'))}`;
  const error = new GitError('git worktree add', stderr, 128, { gitDir });
  expect(error.message).toContain(`the workspace${shown(crew).slice(shown(workspace).length)}`);
  expect(error.message).toContain(`the repository${shown(join(gitDir, 'index')).slice(shown(gitDir).length)}`);
  expect(error.message).not.toContain(shown(workspace));
  expect(error.message).not.toContain(shown(gitDir));
  expect(error.stderr).toBe(stderr);
});

it('never substitutes a filesystem root when hub.git is directly below it', () => {
  const root = parse(resolve('hub.git')).root;
  const gitDir = join(root, 'hub.git');
  const crew = join(root, 'crew-1');
  const stderr = `fatal: cannot create ${crew} or read ${join(gitDir, 'index')}`;
  const error = new GitError('git worktree add', stderr, 128, { gitDir });
  expect(error.message).toContain(crew);
  expect(error.message).toContain(`the repository${join(gitDir, 'index').slice(gitDir.length)}`);
  expect(error.message).not.toContain('the workspace');
  expect(error.stderr).toBe(stderr);
  expect(new GitError('git status', `fatal: cannot read ${crew}`, 128, { gitDir: root, workTree: root }).message)
    .toBe(`Git status failed (exit 128): fatal: cannot read ${crew}`);
});

it('removes repository and temporary paths from the last diagnostic while retaining full evidence properties', async () => {
  const workTree = join(tmpdir(), 'private-repository');
  const gitDir = join(workTree, '.git');
  const last = `fatal: cannot read ${join(gitDir, 'index')}, ${join(workTree, 'src', 'a.js')}, ${join(tmpdir(), 'private-cache')}`;
  const stderr = `earlier diagnostic\n${last}\n\n`;
  const result: ProcessResult = { stdout: '', stderr, exitCode: 128, signal: null, timedOut: false,
    aborted: false, truncated: false, lingering: false, durationMs: 1 };
  const git = createGit({ gitDir, workTree, redact: rawOutput, runner: () => Promise.resolve(result) });
  const error: unknown = await git.run(['--literal-pathspecs', 'diff', '--', 'src/a.js']).catch((error: unknown) => error);
  if (!(error instanceof GitError)) throw new Error('Expected a Git failure');
  expect(error.message).toContain('Git diff failed (exit 128): fatal: cannot read the repository');
  expect(error.message).toContain('the temporary folder');
  expect(error.message).not.toContain(workTree);
  expect(error.message).not.toContain(gitDir);
  expect(error.message).not.toContain(tmpdir());
  expect(error.message).not.toContain('earlier diagnostic');
  expect(error.command).toContain(JSON.stringify(gitDir));
  expect(error.command).toContain(JSON.stringify(workTree));
  expect(error.stderr).toContain(stderr);
});
