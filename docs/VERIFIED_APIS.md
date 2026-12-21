# Verified APIs

Checked on 22 Dec 2026 against the installed versions: `@future-agi/omega-core|sdk|memory` 1.0.1, Tirion 0.3.0.977, Node 24.12, Windows 11. "ran" means a script was run and the result seen. "types" means read from the installed declarations only.

## Omega imports
- `@future-agi/omega-sdk`: `createOmega`, `agent`, `tool`, `runAgent` (ran).
- `@future-agi/omega-core`: `defineCrew`, `runVerifiedTaskTree`, `createProviderFromModel`, `chatCompletionsModel`, `SqliteMemoryStore`, `SqliteOmegaDurableTaskJournalStore`, `runOmegaDurableTaskEpoch`, `planOmegaDurableTaskRecovery`, `createSpendBudgetLedger`, `createSpendBudgetedModelProvider` (ran). `defineCrew` and `runVerifiedTaskTree` are not exported by the SDK.
- `@future-agi/omega-core/testing`: `scriptedModel({ id, turns })`, `functionModel({ id, respond })` (ran).

## Durable epoch (ran, killed at five points, always one commit)
```ts
const journal = await SqliteOmegaDurableTaskJournalStore.open(file);
const plan = await planOmegaDurableTaskRecovery({ taskId, epochId, journal, expectedStepIds, staleAfterMs: 0 });
const receipt = await runOmegaDurableTaskEpoch({
  taskId, epochId, journal, claimLeaseMs,
  takeOverStepIds: plan.startedStepIds,                // only while holding the single-instance lock; the 'unsafe' list is empty when the clock went back
  steps: [{ stepId, stepKind: 'activity', handler: async ({ priorResults, idempotencyKey }) => ({ result }) }],
});
// receipt.status: 'succeeded' | 'failed'; receipt.steps[]: { stepId, status, replayed, error? }
```
- A succeeded `activity` step is replayed from the journal, never run again.
- A step that was running when the process died stays claimed (10 minutes by default) and must be taken over.
- The handler runs again after a takeover, so it must first look for its own finished work (a commit trailer, an open pull request).
- The journal store and our own `DatabaseSync` tables can share one SQLite file in WAL mode.

- Omega stores every throw of a handler as `failed`, also an `AbortError`, and `failed` is final: running the epoch again throws `transition conflict`. A wrapper around the journal whose `save` refuses `failed` keeps the step `started`.
- Results must be plain JSON. A `Date` or an `Error` comes back as `{}`.
- 1,308 records of 20 KB make a 28 MB file; a recovery plan took 91 ms at worst.

## Verified task tree (ran)
`runVerifiedTaskTree(goal, { solve, certify, decompose, maxAttemptsPerNode, deadRouteThreshold, maxDepth, concurrency, budget, signal, onEvent })` returns `{ verified, root, nodes, usage, reason? }`.
- Set `deadRouteThreshold` equal to `maxAttemptsPerNode`. Its default of 2 ends the retries early.
- Use `maxDepth: 0` for one unit of work.
- A throw in `solve` or `certify` rejects the whole tree. Return a `fail` verdict instead.
- `fail` retries with the evidence as `ctx.feedback`. `insufficient` is never retried.
- The attempt count is not saved. Read it from our own records after a restart.

## Crew (ran)
`defineCrew({ app, tasks: [{ id, agent, description, expectedOutput, context?, outputSchema?, maxRetries?, guardrail? }] }).kickoff(inputs, { sessionId })`.
A guardrail returns `{ ok: true }` or `{ ok: false, feedback }`, or `{ ok: true, output }` to replace the output. When it still fails on the last try, the whole result is lost (`guardrail_failed`), so repair the output in code on the last try. `guardrailMaxRetries` sets the number of tries.
Pass lists as a JSON array in `inputs`, never as one string: a string over 8,192 characters is refused, and so are inputs over 65,536 in total.

## Traces (ran on Windows)
`createOmega({ trace: new FileTraceSink(file) })`; a run result has `traceId`; `await sink.list(traceId)` gives its events. 150 runs stayed at 0.5 MB.

## Agents and models (ran)
- Give Omega agents read-only tools. Git, Tirion, tests and SonarQube run only inside epoch steps.
- Keep `maxTurns` at 4 or more. With 2 turns left Omega tells the model to conclude, and it may return empty strings that pass the schema. Reject empty strings.
- `ANTHROPIC_BASE_URL` in the environment is honoured. Do not pass it on by accident.
- With `spendBudget: { maxRunUsd }` also set `priceTable` and `reserveOutputTokens`. Without the first the call is refused, without the second every answer is cut at 1,024 tokens. Checked with `reserveOutputTokens: 16000`.
- `chatCompletionsModel({ id, model, baseUrl, apiKey })` works with an OpenAI-compatible server; `baseUrl` ends in `/v1`.
- A blocking spend budget refuses a custom provider that does not declare `honorsMaxOutputTokens`. `chatCompletionsModel` works.

## Avoid on Windows (ran)
- `FileOmegaAuditLogStore.record()` always throws `EPERM fsync`.
- A tool journal on `createOmega` refuses to resume a started tool after a kill.

## Memory (ran)
`const m = await SqliteMemoryStore.open(file); await m.put({ kind: 'procedural', scope: 'workspace', workspaceId, content, tags, importance, metadata }); await m.search({ text, scopes: ['workspace'], workspaceId, limit })`

## Tirion headless (ran)
```
tirion -C <dir> --prompt @task.md --format result-json --result-file r.json --timeout N
       --session-id <id> | --resume <id>   --prompt-permission-mode fail-on-ask
```
- Exit codes: 0 done, 1 failed or incomplete, 2 usage, 3 not found, 75 connection lost, 130 SIGINT, 143 SIGTERM or timeout.
- `exit_classification`: success, incomplete, failure, permission_fail, structured_output_invalid, budget_cap, connection_lost, cancelled.
- Cost: `usage.turn.estimated_usd_micros`, and `usage.session` across resumes. It is null when nothing was sent.
- A hard kill leaves no result file, keeps the file edits, and `--resume` works. `usage.session` then includes what was spent before the kill.
- Exit 1 with `recovery_exhausted` can mean only that the last test run was red. Judge the work with our own checks, never with the exit code alone.
- Session ids belong to one workspace folder.
- Reject a run when `sandbox_degraded` is true.
- `fail-on-ask` ends the run at the first question, so capabilities must be `allow` or `deny`, never `ask`. `allow-and-record` approved writes outside the workspace: do not use it.
- `[tools] shell = "cmd"`: under Windows PowerShell 5.1, `npm` is blocked.
- To limit edits: access profile with `edit = "deny"` plus an allow rule such as `Edit(src/**)`. Code started by a test run can still write elsewhere, so always check the Git diff afterwards.
- A linked worktree does not isolate the main checkout. Use a bare hub clone and add worktrees to that.
- Vortex needs a paid plan and is not available here. Leave its variables unset.

## SonarQube Cloud REST (ran without a token, on public projects)
- `GET /api/measures/component?component=&pullRequest=&metricKeys=alert_status,quality_gate_details` gives the gate and its conditions.
- `GET /api/issues/search?componentKeys=&pullRequest=&issueStatuses=OPEN,CONFIRMED&ps=&p=`. An unknown project returns 200 with `total: 0`, so first check it with `GET /api/project_analyses/search?project=&ps=1`, which returns 404.
- `GET /api/project_pull_requests/list?project=` gives `key`, `commit.sha`, `analysisDate`, `status.qualityGateStatus`.
- Gate values: OK, WARN, ERROR, NONE. NONE means not computed, never a pass.
- The free plan analyses `main` and pull requests that target `main`. Match the analysed commit to the pushed commit before reading a verdict.
- 429 means wait, then retry.
