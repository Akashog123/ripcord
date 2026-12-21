# 01 Foundation: config, redaction, processes, Git worktrees

Everything later runs on these modules while nobody is watching, on Windows, macOS and Linux. Write them so
that a `kill -9` at any line leaves something the next start can repair. No Omega, no SQLite yet.

## src/config.ts
`loadConfig(env: NodeJS.ProcessEnv, cwd: string): Config`, validated with zod, no side effects, no reading of
`process.env` inside. Invalid input throws one `ConfigError` that lists every problem by variable name and
never contains a value.

| Variable | Default | Rule |
| --- | --- | --- |
| `OMEGA_MODEL` | `openai:gpt-6.1-terra` | `provider:model` |
| `OMEGA_BASE_URL` | none | URL of an OpenAI-compatible server |
| `OMEGA_API_KEY` | none | secret |
| `SONAR_TOKEN` | none | secret; optional, because public projects can be read without one |
| `SONAR_ORG`, `SONAR_PROJECT_KEY` | none | non-empty when present |
| `SONAR_HOST_URL` | `https://sonarcloud.io` | https, or http on localhost |
| `TARGET_REPO_PATH` | `./target-workspace` | resolved against `cwd` |
| `TARGET_BASE_BRANCH` | `main` | a safe Git branch name |
| `GATE_MODE` | `local` | `local` or `github-pr` |
| `SHIFT_DURATION_HOURS` | `6.2` | above 0, at most 24 |
| `POLL_COOLDOWN_SECONDS` | `180` | 5 to 3600 |
| `MAX_ATTEMPTS_PER_ISSUE` | `3` | 1 to 5 |
| `MAX_USD_BUDGET` | `15` | above 0 |
| `TIRION_BIN` | `tirion` | non-empty |
| `TIRION_TIMEOUT_SECONDS` | `600` | 30 to 3600 |
| `REPORT_WEBHOOK_URL` | none | https; secret, because a webhook URL is a credential |

An empty string counts as not set. `Config` exposes `secrets: readonly string[]` for the redactor.
`GATE_MODE=github-pr` needs `SONAR_PROJECT_KEY`. Also write `.env.example` with every variable, a short
comment each, and no real values.

## src/redact.ts
`createRedactor(secrets: readonly string[]): (text: string) => string`. Replaces every known secret value (6
characters or longer, longest first, also in its URL-encoded form) and common token shapes (`sk-`, `sqp_`,
`squ_`, `sqa_`, `ghp_`, `gho_`, `github_pat_`, `Bearer <token>`, `user:password@` in a URL) with
`[redacted]`. It must not run in quadratic time on a 1 MB line.

## src/process/run-process.ts
`runProcess(options): Promise<ProcessResult>` around `spawn`, always `shell: false`.
- Options: `command`, `args`, `cwd`, `env` (the complete environment for the child, required, nothing is
  inherited silently), `timeoutMs` (required), optional `signal`, `input`, `maxOutputBytes` (default 4 MiB for
  each stream, keeps the start and the end, and marks the cut).
- Result: `exitCode: number | null`, `signal`, `stdout`, `stderr`, `timedOut`, `aborted`, `truncated`,
  `durationMs`, `spawnError?`. A missing program or a non-zero exit is a result, never a throw.
- On timeout or abort it ends the whole process tree, then waits for the exit. Windows:
  `taskkill /PID <pid> /T /F`. Elsewhere: start the child in its own process group, send `SIGTERM` to the
  group, then `SIGKILL` after 5 seconds.
- `baseEnv(source)` returns only what programs need to start (`PATH`, `SystemRoot`, `ComSpec`, `PATHEXT`,
  `TEMP`, `TMP`, `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `LANG`, `TZ` and similar), matching names
  without regard to case. It never passes a variable whose name contains `TOKEN`, `KEY`, `SECRET` or
  `PASSWORD`, and never `NODE_TEST_CONTEXT`, `NODE_OPTIONS`, `VITEST*` or `npm_config_*`: an inherited
  `NODE_TEST_CONTEXT` makes `node --test` run nothing and exit 0.

## src/process/npm.ts
`npmCommand(args): { command, args }` runs npm through `process.execPath` and npm's own `npm-cli.js`, because
Node refuses to start `npm.cmd` without a shell. Find the CLI next to the Node executable (Windows layout and
POSIX layout). Throw a clear error when it is not there.

## src/process/orphans.ts
After a `kill -9`, a child such as Tirion can still be editing files. `stopOrphans(marker, deps?)` finds
every process whose command line contains `marker` (a unique id we pass on the child's command line), ends
each tree, and returns the pids. It never touches its own process or its ancestors. The marker must match
`^nw-[a-z0-9-]{8,}$`, else it throws. Windows: `powershell -NoProfile -NonInteractive` with
`Get-CimInstance Win32_Process`, output as JSON. Elsewhere: `ps -eo pid=,ppid=,args=`. Keep parsing in pure
functions so it can be tested with fixtures.

## src/git/git.ts
`createGit(cwd, options)` with a typed `run(args)`. Sets `GIT_TERMINAL_PROMPT=0` and passes
`-c core.longpaths=true -c core.autocrlf=false`. A failure throws `GitError` with the redacted command and
standard error. Helpers: `head()`, `isClean()`, `changedFiles(from?, to?)` (NUL-separated, renames shown as
both paths, untracked files included when comparing the working tree), `commitAll(message, author)`.

## src/git/worktree.ts
`WorktreeManager({ repoPath, root, git })`, where `root` is `<cwd>/.nightwatch/worktrees`.
- `worktreeName(issueKey)`: letters, digits, `.`, `_` and `-` only, at most 60 characters, no leading dot or
  dash, no trailing dot, no Windows device name (`CON`, `NUL`, `COM1` ...). When anything changed, append a
  short SHA-256 of the original key, so two keys never share a folder. Compare names without case.
- `create(issueKey, baseSha)`: branch `nightwatch/fix-<name>`. Safe to call again: when the worktree is
  already registered at that path and branch, reset it to `baseSha`; when a half-made folder or a stale
  registration is there, remove it and start clean.
- `resetTo(path, sha)`: remove a stale `index.lock` for that worktree, end a half-done merge, rebase or
  cherry-pick, `git reset --hard <sha>`, `git clean -fd`, then prove it: `HEAD` equals `sha` and the status is
  empty, else throw. Ignored files such as `node_modules` stay.
- `remove(path)`: first walk the folder without following links and refuse (`UnsafeWorktreeError`) when any
  symlink or junction points outside the worktree; then `git worktree remove --force` and `git worktree prune`.
  This protects real data: a junction inside a removed worktree once emptied the folder it pointed to.
- Every method checks that the resolved path is strictly inside `root`.

## Tests (tests/)
Use real temporary Git repositories under `.nightwatch/test-tmp` in the workspace, and real child processes.
Cover at least: every config rule and the no-values error; redaction of values, encodings and shapes; exit
code, missing program, output cap, timeout that really ends a grandchild (prove its pid is gone); `baseEnv`
dropping secrets and `NODE_TEST_CONTEXT`; orphan parsing for both platforms and one real orphan ended by its
marker; hostile issue keys (`../../x`, `CON`, 300 characters, two keys that differ only in a stripped
character); `resetTo` after a dirty edit, an untracked file, a leftover `index.lock` and a half-done merge;
`create` twice; `create` over a half-made folder; `remove` refusing a junction that points outside, with the
outside file still there afterwards. A test cleans up what it made.
