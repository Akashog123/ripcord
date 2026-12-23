# 01 Foundation: config, redaction, processes, disposable folders

Everything later runs on these modules while nobody is watching, on Windows, macOS and Linux.

**The rule that keeps a crash harmless: a folder is never repaired and never used twice.** All work starts from
a commit, happens in a new folder, and its result is saved as a commit before anything looks at it. After a
`kill -9` the next start throws the old folders away and opens new ones. Before `recover()` runs, the caller
holds the instance lock, waits for previous writers to finish, and stops any remaining writers. If any writer
survives, startup stops without recovery: every disposable folder shares the same Git folder.

All TypeScript must be erasable by Node's type stripping: `erasableSyntaxOnly: true`, with no constructor
parameter properties, enums or namespaces.

## src/config.ts
`loadConfig(env: NodeJS.ProcessEnv, cwd: string): Config`, validated with zod, no side effects, no reading of
`process.env` inside. Invalid input throws one `ConfigError` that lists every problem by variable name and
never contains a value. The environment holds secrets, limits and program paths. Everything about the target
repository is in the target file (spec 03), so no fact has two homes.

| Variable | Default | Rule |
| --- | --- | --- |
| `OMEGA_MODEL` | `openai:gpt-6.1-terra` | `provider:model`, used by the crew |
| `OMEGA_INSPECTOR_MODEL` | `openai:gpt-6.1-sol` | `provider:model`, must differ from `OMEGA_MODEL` |
| `OMEGA_BASE_URL` | none | URL of an OpenAI-compatible server |
| `OMEGA_API_KEY` | none | secret |
| `SONAR_TOKEN` | none | secret; optional, because public projects can be read without one |
| `SONAR_ORG` | none | non-empty when present |
| `SONAR_HOST_URL` | none | self-hosted override; https, or http on localhost; otherwise target `sonarHost`, then `https://sonarcloud.io` |
| `TARGET_FILE` | `./ripcord.target.json` | resolved against `cwd` |
| `TARGET_REPO_PATH` | `./target-workspace` | resolved against `cwd`; holds the hub and all disposable folders |
| `SHIFT_DURATION_HOURS` | `6.2` | above 0, at most 24 |
| `POLL_COOLDOWN_SECONDS` | `180` | 5 to 3600 |
| `MAX_ATTEMPTS_PER_CHANGE` | `3` | 1 to 5 |
| `MAX_USD_BUDGET` | `15` | above 0 |
| `WORKERS` | `2` | 1 to 4 changes at the same time |
| `TIRION_BIN` | `tirion` | non-empty |
| `TIRION_TIMEOUT_SECONDS` | `600` | 30 to 3600 |
| `TIRION_ENV_PASS` | none | comma-separated names of variables that Tirion needs, for example a proxy key |
| `REPORT_WEBHOOK_URL` | none | https; secret, because a webhook URL is a credential |

An empty string counts as not set. Secrets are trimmed, because a key from a file often ends in a line break, and
then the redactor would look for the wrong text. `Config` exposes `secrets: readonly string[]` for the redactor,
including the values of the variables named in `TIRION_ENV_PASS`. Also write `.env.example` with every variable,
a short comment each, and no real values.

## src/redact.ts
`createRedactor(secrets: readonly string[]): Redactor`, where `Redactor = (text: string) => string`. Replaces with
`[redacted]`:
- every known secret of 6 characters or more, also as written by `encodeURIComponent`, by `URLSearchParams` and by
  `JSON.stringify` (without the outer quotes), and as the user or password of a base64 Basic header;
- common token shapes: `sk-` followed by at least 16 token characters, `sqp_`, `squ_`, `sqa_`, `ghp_`, `gho_`,
  `github_pat_`, `Bearer <token>`, and `user:password@` in a URL.
Find all matches of all patterns separately, merge ranges that touch or overlap, then replace. One alternation is
wrong, because an early match can hide a longer secret behind it. A token must also be found after a JSON escape
(`\n`), a colour code, `%3D` and an underscore, so do not anchor the shapes with `\b`. It must not run in
quadratic time on a 1 MB line.

## src/process/programs.ts
`findProgram(name, env)` returns the absolute path of a program from `PATH` (with `PATHEXT` on Windows), and
throws `ProgramNotFound` with `<name> was not found in PATH` when it is missing. For an absolute name, say `<base name> was not found at its configured path`, never the local folder. On Windows a bare name is looked up in the working folder first, so a `git.exe` inside
the target repository would run instead of Git. Every program is started by its absolute path.

## src/process/run-process.ts
`runProcess(options): Promise<ProcessResult>` around `spawn`, always `shell: false`.
- Options: `command` (absolute path), `args`, `cwd`, `env` (the complete environment for the child, required,
  nothing is inherited silently), `timeoutMs` (required), `redact` (required: a `Redactor`, or the exported
  constant `rawOutput` when a program reads the output as data), optional `signal`, `input`, `onLine` (called for
  each complete line of standard output, already redacted), `maxOutputBytes` (default 4 MiB for each stream, keeps
  the start and the end, and marks the cut). Emit each complete line at its line break, even when that line was
  truncated, then reset the per-line buffer so later complete lines are not lost.
- Result: `exitCode: number | null`, `signal`, `stdout`, `stderr`, `timedOut`, `aborted`, `truncated`,
  `lingering`, `durationMs`, `spawnError?`. A missing program or a non-zero exit is a result, never a throw. The
  message of `spawnError` is redacted. `truncated` is true whenever any output was dropped, also while decoding.
- On timeout or abort it ends the whole process tree, then waits for the exit. Windows:
  `taskkill /PID <pid> /T /F`. Elsewhere: start the child in its own process group, send `SIGTERM` to the
  group, then `SIGKILL` after 5 seconds. An abort that arrives after the direct child has exited, while the
  streams are still open, still ends the group.
- When the direct child has exited, wait at most 2 seconds for the streams, then return with `lingering: true`.
  If a termination is still running at that moment, wait for it first. The promise settles within 10 seconds
  after a timeout or an abort, whatever the processes do. No error may escape from a callback.
- Node copies `NODE_V8_COVERAGE` into every child unless the environment names it: suppress that.
- `baseEnv(source)` returns only what programs need to start (`PATH`, `SystemRoot`, `ComSpec`, `PATHEXT`,
  `TEMP`, `TMP`, `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `LANG`, `TZ` and similar), matching names
  without regard to case. It never passes a variable whose name contains `TOKEN`, `KEY`, `SECRET` or
  `PASSWORD`, and never `NODE_TEST_CONTEXT`, `NODE_OPTIONS`, `VITEST*` or `npm_config_*`: an inherited
  `NODE_TEST_CONTEXT` makes `node --test` run nothing and exit 0.

## src/process/npm.ts
`npmCommand(args): { command, args }` runs npm through `process.execPath` and npm's own `npm-cli.js`, because
Node refuses to start `npm.cmd` without a shell. Find the CLI next to the Node executable (Windows layout and
POSIX layout). Throw a clear error when it is not there.

## src/process/leftovers.ts (replaces orphans.ts)
`endProcessesUnder(folder, deps?): Promise<{ ended: number[]; survived: number[]; foreign: { pid: number; name: string }[] }>` finds every process whose
command line contains the absolute path of `folder`, in either slash style and without regard to case on Windows,
followed by a separator, a quote, a space or the end. Every program we start for a change gets such a path on its
command line. Selection also requires an executable name from the configured program list (by default `node`,
`git`, or `tirion`), never merely that name in command-line text. A matching foreign program and all its children
are protected, as are our process and its ancestors. If a selected tree contains a protected process, end only
the selected process and its unprotected descendants individually, without a tree kill. Report processes that
cannot safely be ended in `survived` only when the last fresh listing still contains them: matching processes,
or unprotected members of an attempted tree with the same pid and creation time, including unsignalled shells.
Newly observed children of remembered processes are survivors too, following creation-time-safe parent links.
Report the surviving programs and their pids in a recovery-blocked warning. Gone or reused identities are
not survivors unless the new process itself matches the folder. Shells never protect their
children, and are ended only when they name the folder and have no children left. Protected processes naming the
folder are reported in `foreign`. On Linux, executable identity comes from `/proc/<pid>/exe`, falling back to the
first argument, never the thread name from `comm`.
- `folder` must be absolute and at least three levels deep, else it throws.
- Read the process list with the creation time. Before each signal, check that the pid still has the same creation
  time, because a pid can be used again. Follow parent links only when the child was not created before the
  parent; keep the link when either creation time cannot be parsed.
- Repeat until a new list shows no match, at most three times.
- Windows: `powershell -NoProfile -NonInteractive` with `$ErrorActionPreference = 'Stop'` and
  `Get-CimInstance Win32_Process`, output as JSON. Elsewhere: `ps -eww -o pid=,ppid=,lstart=,args=`. A list that
  does not contain our own process is an error, never "nothing found". Each listing has a 60-second limit;
  retry a failed listing once, except on abort. Report the failure reasons without process data.
  Start the PowerShell command with `$env:PSModulePath = "$PSHOME\Modules";` to restrict discovery to system
  modules, followed by `[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false);` so JSON preserves curly
  quotes, arrows and non-Latin characters on PowerShell 5.1. A suite abort keeps the caller's reason even if
  cleanup fails; report the cleanup failure in a warning.
- No writer may remain before recovery. The caller waits for writers to finish and stops the startup if any survive.

## src/git/git.ts
`createGit({ gitDir, workTree?, redact })` with a typed `run(args, { index?, input?, allowExitCodes?, timeoutMs? })`.
Calls default to two minutes unless the caller supplies a time limit.
- Always passes `--git-dir` and, when there is one, `--work-tree`, as absolute paths. It never lets Git search for a
  repository: a folder that lost its `.git` file would otherwise make Git act on the repository around it.
- Always passes `-c core.longpaths=true -c core.autocrlf=false -c core.hooksPath=<an empty folder of ours>
  -c core.fsmonitor=false -c status.showUntrackedFiles=all -c gc.auto=0`, and sets `GIT_TERMINAL_PROMPT=0`,
  `GIT_CONFIG_NOSYSTEM=1` and an empty global configuration. Pushing goes through `gh` (spec 04).
- A failure throws `GitError`; its message gives only the subcommand, exit code or ending, and a diagnostic of at most 300 characters after path replacement. Prefer the first `remote: error:`, then `fatal:`, then `error:` line, ignoring `hint:` and a generic `error: failed to push some refs` when another error fits. Otherwise use the last nonempty non-hint line. Replace Git-directory, workspace parent, worktree and temporary-folder paths with plain words, longest first, never roots. Match Windows paths without regard to case, consume an optional POSIX `/private` prefix, and replace only complete folders followed by a separator, quote, space, colon, comma or the end.
  Keep the full redacted `command` and `stderr` properties in step evidence; classifiers use those properties and `timedOut` or `aborted`, and neither timeout nor abort becomes `SnapshotRefused`.
- `resolveCommit(text)` uses `rev-parse --verify --end-of-options <text>^{commit}`. Every other method takes a full
  commit id and refuses anything else, so a name can never be read as an option.

## src/git/hub.ts (replaces worktree.ts)
A hub is a bare clone that belongs to Ripcord alone.
- `Hub.open({ path, origin, redact })` clones with full history into a temporary name and renames it when it is
  complete, or opens the hub that is there. If the hub folder is missing, remove any old `<hub>.config` before
  cloning. An origin mismatch names the hub folder and instructs the person to delete it and start again.
  A shallow hub is refused, because blame would be wrong. `fetch()`
  updates `refs/remotes/origin/*`. The first clone has a 15-minute time limit; other calls keep their default.
  Save the initial configuration next to the hub as `<hub>.config`, without overwriting it on restart. Finishing
  the clone retries transient rename failures for ten seconds. Publish the backup by writing and flushing a random
  sibling, closing it, then renaming it. Refuse a backup without `bare = true` or `[remote "origin"]` and say
  which hub and backup to delete. Before the first Git command on restart, compare config bytes with this backup
  and atomically restore any difference; `recover()` reports the restoration once.
- `recover(): Promise<string[]>` is called once after opening, while the program holds its instance lock and
  before any other hub operation. It removes top-level `*.lock` files, locks under `refs/**` and `worktrees/**`,
  `ripcord-index-*` folders and sibling `<hub>-clone-*` folders, returns their paths, and follows no symlink or
  junction or unrelated path. Retry `EBUSY`, `EPERM` and `EACCES` for up to thirty seconds. Remove the hub's
  `config.worktree` and restore the saved configuration whenever its bytes differ, including otherwise harmless
  keys and `extensions.worktreeConfig`. Checkout and snapshot use the same comparison and restore before any
  Git command that reads files. The result includes notes for configuration restoration and link-blocked pruning.
- `fetchTags(url)` fetches only `refs/tags/*` from that URL, without updating branch refs or using the origin's
  branch refmap, prunes stale tags, and has a 15-minute time limit.
- `folder(commit, { root, label }): Promise<Folder>` makes `<root>/<label>-<8 random hex digits>` with
  `git worktree add --no-checkout --detach`, followed by `reset --hard` through the folder's Git so the checkout
  process names its worktree on the command line. `label` allows only letters, digits and `-`, at most 40 characters. `Folder` has
  `path`, `commit` and its own `git`.
- `snapshot(folder, { parent, message, author }): Promise<{ commit, tree, changed: string[]; ignored: string[]; ignoredComplete: boolean }>` saves what is on
  disk as a commit, whatever the coding agent did to the index, `HEAD`, branches or `.git`: use a new temporary
  index (`GIT_INDEX_FILE`), `read-tree <parent>`, `add --all`, `write-tree`, `commit-tree`. Files with conflict
  markers are saved like any other. Refuse new submodules (mode 160000) and new symlinks (mode 120000).
  Report all ignored on-disk paths in `ignored`, collapsing ignored folders with `ls-files --directory`.
  An entry ending in `/` represents every file below that folder; callers must compare it as a directory prefix.
  If that listing still exceeds the output cap, save the snapshot with `ignoredComplete: false` and no
  potentially partial paths; otherwise return `ignoredComplete: true`. Other listing failures remain errors.
- `compose({ base, take: [{ from, paths }], message, author })` builds a commit without any folder: the tree of
  `base`, with the listed paths replaced by their version in `from`, or removed when `from` does not have them.
  Index changes must work in a bare hub, using `update-index --index-info` rather than worktree-dependent removal.
- `keep(name, commit)` stores `refs/ripcord/<name>` and `kept(name)` reads it. Keeping the same commit again is
  fine; a different commit under the same name throws.
- `close(folder)` unlocks the worktree registration before deleting the folder with `fs.rm` and pruning it,
  including an `initializing` lock left by a killed Git; an already unlocked or absent registration is harmless.
  It never throws for a file that is
  in use: it returns `{ removed: false, reason }`. A folder that is already gone returns `{ removed: true }`.
- `sweep(root)` closes everything a crash left behind and returns what could not be deleted. It deletes only direct
  children of `root` that match the name pattern, and only when `root` contains the file `.ripcord-folders`, which
  `folder` writes. Anything else in there stays.
- Two calls at the same time must not disturb each other. Serialize `worktree add`, `unlock` and `prune` within
  each hub with a promise queue. Git locks its worktree list for a moment: retry a lock error for up to 10 seconds.

## Tests (tests/)
Use real temporary Git repositories under `.ripcord/test-tmp` in the workspace, and real child processes. Cover:
- every config rule and the no-values error; a secret with a trailing line break;
- redaction of values, encodings, overlapping secrets, a token after `\n`, after a colour code and after `%3D`;
- exit code, missing program, output cap, a timeout that really ends a grandchild. Start the grandchild through a
  middle process that is not Node (`cmd /c` or `sh -c`), because on Windows Node ends its own direct children
  without any tree kill and the test would prove nothing;
- a planted `git.exe` (or `git`) in the working folder that must not run;
- `endProcessesUnder`: both list formats from fixtures, a real process, a folder whose name is the start of
  another folder's name, an empty list, a changed creation time;
- `snapshot` after the agent committed, switched branch, staged half of the files, set `--skip-worktree` on an
  edited file, deleted `.git`, left a conflict, or made a nested repository;
- a repository around the workspace that must stay untouched in every test;
- `compose` with changed, added and removed paths; `keep` twice; a kill in the middle of `folder` and of the first
  clone, then a clean start; `sweep` leaving a stranger's folder alone;
- `close` with a junction inside that points outside: the outside file is still there. Build that junction in a
  temporary folder that is not a Git worktree.
A test cleans up what it made.
