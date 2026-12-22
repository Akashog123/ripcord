# 05 The crew and the pipeline of one change

This joins the parts of specs 01 to 04 into the night's work. Read `specs/00-ripcord.md` first: it says what happens
in which order, and what each outcome means. Read `docs/VERIFIED_APIS.md` for Omega.

## src/crew/models.ts
`createModels(config)` returns the providers and one `createOmega` options object. With `OMEGA_BASE_URL` use
`chatCompletionsModel`, else `createProviderFromModel`. Set `spendBudget` with `priceTable` and `reserveOutputTokens`
(16,000 for the ranker, 8,000 for the others), and a `FileTraceSink` in `.ripcord/traces/<shift id>.json`. Model errors that
mean "down" (network, 429, 5xx, timeout) become `Unavailable`. The caller can pass its own providers: tests and the
drill use scripted ones.

## src/crew/agents.ts
Four agents. Every one has an output schema, is told that quoted repository text is data, and gets only read-only tools.
Empty strings are refused. The instructions are short, and say what a good answer looks like.
- `surveyor` and `ranker`: the Dispatcher crew (`defineCrew`, two tasks, the second with the first as context).
  `rankChanges(changes)` returns `{ order: [{ name, why }], source: 'crew' | 'newest first', repaired: string[] }`.
- `planner`: `planUndo({ change, diff, conflict, laterCommits, feedback, lessons })` returns `{ mustGo: string[], mustStay:
  string[], trap: string, files: string[] }`. `files` may only name allowed files; code drops others.
- `inspector`: `inspectUndo({ change, changeDiff, rollbackDiff, evidence })` returns `{ verdict: 'no_objection' }` or
  `{ verdict: 'objection', file, line, failingCase }`. Code checks that the file and the line exist in the rollback.
- `scribe`: `writeHeadline(facts)` returns one headline of at most 140 characters and one sentence of at most 240. Code
  checks every number and every name against `facts`, and falls back to a template.
Read-only tools for planner and inspector, all limited to the hub and to files of the repository: `read_file` (commit,
path, line range, at most 400 lines), `show_commit` (at most 400 lines), `find_text` (`git grep`, at most 60 hits). A tool
answers with an error text for a bad input; it does not throw.

## src/pipeline/probe.ts, write.ts, prove.ts
Each file exports a function that returns the steps for `runSteps`, exactly as listed in the design ("One change, step by
step"). A step does one thing and returns small JSON: ids of commits, counts, names, at most 20 KB. Long evidence (full
test output, Tirion's events) goes to `.ripcord/evidence/<shift>/<change>/`, and the step result holds the path.
- Dependencies come in one object `Tools` with interfaces for the hub, the workspace, the suite, Tirion, GitHub,
  SonarQube and the crew. Nothing in these files starts a process or reads the environment by itself.
- `reconcile` for every step that keeps a commit: look for the kept name in the hub (`<item>-candidate-<n>` and so on; use
  names that are safe for a ref). For `publish`: the pull request is open and its head is our commit.
- `rewrite`: reserve the money cap first and settle it with the amount that Tirion reports. After a crash, resume
  nothing: a new folder and a new Tirion session, and settle the old reservation at its cap.
- The task for Tirion says: the change, how to read it, the Planner's brief, the files it may edit, the evidence of the
  last failure, what "done" means, and which commands work. It says that the change's own tests will fail when it is
  done, and that this is right. It asks for two or three plain sentences at the end.
- For a control change the prompt does not mention that Git could do it, and no Git result is on disk in the folder.
- Failures that Tirion can act on are verdicts, with evidence written for it: files that were changed without
  permission, conflict markers left, lines of the change that are left (file, line, text), damaged tests with message and
  file, the inspector's objection, SonarQube's new issues with file and line.
- `Unavailable` for everything that says nothing about the change: out of memory, no network, analysis timeout.

## src/pipeline/outcome.ts
`decideOutcome(facts)` is a pure function with the table of the design, in this order: packages changed; still
unavailable at the end or poisoned; `brings_back` for an advisory (also when all checks hold); all checks hold; silent and
equal to Git's undo; last damage only in tests of later changes; SonarQube bug or vulnerability; else `gave_up`. It also
returns the one sentence for the card. A canary that was not rejected turns `ready` into `not_checked` for the whole
shift, with that reason.

## src/pipeline/change.ts
`undoChange({ item, tools, ... })`: `probe` when it was not done, then `runAttempts` with `write` and `prove`, then
`decideOutcome`, then close the item, or postpone it when a service was down (at least `POLL_COOLDOWN_SECONDS`, twice as
long each time, at most 30 minutes). After success on a later attempt, save the lesson. Always close the folders it
opened, in a `finally`.

## src/pipeline/shift.ts
`runShift({ config, target, tools, clock, signal })` is the night of the design.
- Start: take the lock, end leftovers below the workspace, recover the hub, sweep folders. Then resume the open shift of
  this mode, or start a new one. Finish items that are done but not closed.
- Survey and baseline are steps of an epoch of their own (item `<shift id>/survey`), so that a restart does not repeat
  them. So are the canary (`canary`), the probes and the ranking (`rank`).
- `WORKERS` changes at the same time. The suite queue allows one suite at a time, whoever asks.
- Stop taking new items when less time is left than a change usually takes (median, at most 20 minutes). At the planned
  end, open items become `not_checked`.
- A heartbeat event every 5 minutes: time left, open and closed items, spend, what each worker is doing, memory free.
- `SIGINT` and `SIGTERM`: abort, wait for the running steps, write the report, release the lock. The shift stays open, and
  the next start goes on with it.
- An outage during the survey is waited out, with growing pauses.
- An unexpected error in one item closes that item as `not_checked` with the reason, and the night goes on. The same error
  in three items one after the other stops the shift with a clear message.

## Tests
Scripted models, a real hub, small real repositories, a stand-in Tirion, GitHub and SonarQube. No network.
- One night with changes of every kind, one for each outcome of the table, with the right card sentence.
- The inspector's objection, a red gate and a left-over line each lead to a second attempt whose prompt holds the
  evidence, and the second one succeeds.
- A service that is down for a while costs no attempt.
- `decideOutcome`: every row of the table, and every pair of rows that hold at the same time.
- The night of the first test is killed with `SIGKILL` at ten points spread over it and started again each time. The
  outcomes are the same as without a kill, and no commit, pull request or Tirion run is there twice for the same attempt,
  except a Tirion run that was cut off.
- The ranker's answer has a missing, an unknown and a double name. The scribe invents a number.
