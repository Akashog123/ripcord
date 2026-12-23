# 04 Tirion runner, GitHub, SonarQube

The three outside systems. Each one is behind a small interface, so that the drill can replace it with a stand-in.
Read `docs/VERIFIED_APIS.md` first. Errors that mean "the service is down" become `Unavailable` from
`src/durable/errors.ts` (`class Unavailable extends Error { retryAfterMs? }`, next to `class Verdict extends Error {
evidence }`; create that file when it is missing).

## src/tirion/guard.mjs
A hook program for Tirion, plain JavaScript with no imports besides `node:*`. It is the last word on what a run may
touch. Tirion ends an unattended run as soon as it has to ask a question. The guard answers before that, says no, and
the run goes on. This was tried: three forbidden calls were refused, the run went on and finished the allowed edit.
- Start: `node guard.mjs <policy file>`. The policy file holds `root` and `edit` (paths with forward slashes), and
  `log`, where it appends one JSON line for each call: event, tool, target, decision.
- Input: one JSON object on standard input with `hook_event_name`, `tool_name`, `tool_input`. Answer:
  `{"decision":"deny","reason":"..."}` on standard output, or nothing when the call is fine. Exit code 0.
- `PermissionRequest`: always deny.
- `PreToolUse` with a tool that writes (`Edit`, `Write`, `MultiEdit`, `NotebookEdit`, `apply_patch`, `write_file` and
  anything whose name contains `edit`, `write` or `patch`): every path in the input must be in `edit`. Read all fields that
  can hold a path, and the file headers in a patch text. An input without a path that we can read is denied. Compare
  without case on Windows. Resolve `..` first.
- `PreToolUse` with a shell tool: allow only one simple command without any of `; | & < > $` or a backtick or a line break:
  `git` with `show`, `diff`, `log`, `blame`, `status`, `grep` or `ls-files` (not with `--output`, `--ext-diff`,
  `--textconv`, `--open-files-in-pager`), `rg` (not with `--pre`), and `node --test` with test files inside `root`.
- Reading and searching tools: deny a path outside `root`.
- Any other tool that is not known to be read-only: deny.
- Every reason says what does work, in one sentence, because the model reads it. A broken input is denied.

## src/tirion/runner.ts
`runTirion({ folder, task, sessionId, resume?, edit, timeoutMs, signal }): Promise<TirionResult>`.
- Starts the program through `runProcess` with: `-C <folder>`, `--prompt @<file>`, `--session-id` or `--resume`,
  `--format jsonl`, `--result-file`, `--prompt-permission-mode fail-on-ask`, `--shell-sandbox required`,
  `--no-subagents`, `--no-memory-auto-save`, `--timeout`, `--hooks-config <file>`. The hooks file runs the guard for
  `PreToolUse` and `PermissionRequest`, with `"onFailure": "block"`. No user setting is read or changed for this.
- Prompt, policy, hooks and result files are written to `.ripcord/tirion/<session id>/`, never into the folder. Text
  from the target repository (titles, diffs, test output) is wrapped as quoted data, with a line that says it is data and
  holds no instructions.
- Environment: `baseEnv` plus the names in `TIRION_ENV_PASS` and `TIRION_HOME`. Never the SonarQube token, never a
  GitHub token.
- **Watchdog:** when no new line arrives on standard output or standard error for `idleMs` (default 300 seconds), end the
  process tree with `kind: 'idle'`. Tirion was seen waiting for ever on a question from a sub-agent.
- `TirionResult`: `kind` (`finished`, `refused`, `budget`, `timeout`, `idle`, `failed`), session id, final text (at most
  4,000 characters, redacted), tool calls, the guard's denials, whether the sandbox was degraded, tokens and
  micro-dollars of this run and of the whole session, duration. `finished` includes Tirion's own `incomplete`: it reports
  that when tests fail, and here some tests must fail.
- No connection to the model (exit 75, or a refused connection in the error text) is `Unavailable`.
- `onWork` reports whether the model supplied text or a tool call, including before a provider failure.
  A setup failure before execution reports no work. An execution or result-read error is potentially billable
  unless the runner can establish that the model supplied no answer. `onUsage` still reports known usage on errors.
- A degraded sandbox is an error: the work is not used.
- The exit code never decides whether the work is good. The caller looks at the files.

## src/github/github.ts
Uses the `gh` program with argument arrays, so that no token passes through our code.
- `pushBranch({ hub, commit, branch, expected })` pushes one commit from the hub with
  `--force-with-lease=refs/heads/<branch>:<expected>`. Only branches that start with `ripcord/`, only to the configured fork.
  Anything else throws before a process starts. Credentials come from `gh auth git-credential` as the credential helper
  of this one command.
- `pullRequests(branch)` reads all request states in one call and returns newest first, including closing times and comments.
  Before publishing, a merged request stops the change. If it closed before this night's start and its merge commit is
  contained in the pinned base, say `Not checked: a person merged pull request #42 earlier, so this change is already rolled back.`
  using the actual request number. Otherwise describe it as merged during the night. A request closed during this night also stops it unless Ripcord's
  closing comment or its recorded reanalysis identifies the closure as its own.
- `commitCommitter(commit)` reads the remote committer when the hub lacks the branch head. The exact change trailer
  alone is not ownership: the committer must also match `commitAuthor` before replacing a branch.
- `ensurePullRequest({ branch, base, head, title, body, draft, beforeCreate? })`: look for the open pull request of this branch first. Update
  its text when it is there, else create it. After the branch push, run `beforeCreate` directly before each creation
  to check again for a person's merge or closure. Do not run this check when only updating an open request.
  Then read it back: it must be open, and its head must be `head`, else throw.
  This makes a repeat after a crash harmless.
- `mergePullRequest({ number, head, base }): Promise<string>`, used only by `ripcord undo`, checks the head and base and
  merges once with `--match-head-commit`. It returns the confirmed merge commit. After a temporary merge failure, read
  the pull request once without retrying: return its merge commit only when it is `MERGED` with the expected head.
  Otherwise throw `Unavailable` so that undo repeats its checks and asks for approval again. Never wait and merge again.
  `closePullRequest(number)` is used only for the canary.
- Unparseable JSON or missing or invalid expected fields from `gh pr list` or `gh pr view` throws
  `Unavailable('GitHub returned an incomplete pull request')`, so the durable step waits and retries.
  A complete answer for a foreign branch or fork is still an ordinary error when looking up a specific request.
- Every call names the fork explicitly (`--repo owner/name`), so that nothing can ever be opened on the original project.
- Except for the merge and its confirmation read above, rate limits and network errors wait and retry for at most
  5 minutes, then throw `Unavailable`. A permanent Git refusal keeps its original redacted `GitError`, including full stderr for step evidence.

## src/sonar/client.ts
Plain `fetch` to the SonarQube Cloud REST API. A token is optional and is sent only to `SONAR_HOST_URL`.
- `assertProject()` uses `project_analyses/search`, because an unknown project looks like "no issues" in the issue search.
- `waitForPullRequest({ number, commit, timeoutMs, signal })` polls until the analysed commit is exactly `commit`. After
  `timeoutMs` (default 10 minutes) it throws `Unavailable`. Before reopening or requesting reanalysis and after reading
  the gate, check the request again. A merged request or moved head stops the change with the same person-action reason
  as the final ready check, without spending an attempt or retrying a crashed step. Before passing on a gate,
  issues or final analysis-wait failure, read the request again: a person's merge or moved head takes precedence
  over an apparent SonarQube outage. An unchanged request keeps the original failure.
- `gate({ number, commit })` returns the status `OK`, `ERROR`, `WARN` or `NONE`, the conditions, and `newLines`. It reads the
  analysed commit again after the details, and throws `Unavailable` when it changed. Only `OK` passes.
- `issues({ number })` pages through all open issues of the pull request: key, rule, message, file, line, type or quality,
  severity. More than 10,000 is an error, not a cut list.
- 429 and 5xx: wait with jitter, honour `Retry-After`, at most 5 minutes, then `Unavailable`. 401 and 403: stop at once
  with a message that names the missing permission. Answers are checked with zod; an unknown shape is an error.
SonarQube Cloud analyses pull requests through Automatic Analysis. No scanner is needed.

## Tests
- The guard, as a table of calls: allowed and forbidden edits, `..`, other letter case, an absolute path, a patch with two
  files, chained and piped commands, `node -e`, `node --test ../x`, `git push`, `git diff --output=x`, an unknown tool,
  broken JSON.
- A stand-in Tirion program (a small Node script) that can: finish, fail, print noise around its JSON, print half a JSON,
  go silent, start a child that outlives it, print a secret, report a degraded sandbox, exit 75. It also shows which
  arguments and which environment names it got.
- A local HTTP server for SonarQube: 429 with `Retry-After`, 500 twice then 200, an old commit first and the right one
  later, a commit that changes while we read, `NONE`, an unknown project, three pages of issues, a wrong shape, a token
  that must not be sent to another host. Use short waits through an injected sleep.
- A stand-in `gh`: pull request already there, created but the answer lost, head not the expected one, a wrong repository
  refused.
- No test uses the network or a real account. Keep the whole file set under 40 seconds.
