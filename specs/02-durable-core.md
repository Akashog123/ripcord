# 02 Durable core: lock, ledger, steps, attempts, log

The part that makes `kill -9` boring. Read `docs/VERIFIED_APIS.md` first, then the installed declarations
for every Omega call. This spec does not know what the work is: a "work item" is one unit of it.

## Where each fact lives

Every fact has one home. Nothing here may be stored twice.

| Fact | Home |
| --- | --- |
| Which steps of an attempt started, succeeded or failed, their results, the evidence of a failure | Omega's durable journal |
| How many attempts are used up | derived from the journal, never stored |
| Shift with its base commit, queue, outcome of an item, step starts, spend, events | our tables |
| Lessons | Omega's `SqliteMemoryStore`, in its own file |
| Code | commits in the hub; a step result holds only the commit id |
| `runs/night-shift.log`, reports | derived, never read back to decide anything |

Omega's journal and our tables share `.ripcord/state.db`. Our tables never copy a step status. Never call the
journal inside one of our own open transactions: Omega uses its own connection to the same file.

## src/durable/instance-lock.ts
`acquireInstanceLock(file): InstanceLock` holds `BEGIN EXCLUSIVE` on a separate SQLite file. A second process
gets an `AlreadyRunningError` at once. A killed process releases the lock without any cleanup. Only the holder may
take over steps or sweep folders, so `openDurable` needs the lock as an argument.

## src/durable/ledger.ts
`node:sqlite` `DatabaseSync`, WAL, `synchronous = FULL`, `foreign_keys = ON`, busy timeout 5 seconds. The schema
version is in `PRAGMA user_version`; a newer version than the code knows is refused. All SQL uses bound
parameters. Changes that belong together are one `BEGIN IMMEDIATE` transaction, rolled back on a throw. Times come
from an injected clock and are stored as ISO-8601 UTC.
- `shift`: id, mode (`live` or `drill`), base commit, started, planned end, ended, number of resumes. The base commit
  and the planned end never change after the start, also not on a resume.
- `work_item`: key `<shift id>/<name>`, shift, name, title, JSON payload, priority, added, not before (time),
  `outcome` (null or one of the values that the caller lists), reason, closed. Adding a known key again changes
  nothing. A closed item is never reopened. `nextOpen(now)` returns the highest priority, then the oldest, and
  skips items whose "not before" is in the future and items that a worker of this process holds.
  `closeItem` writes the outcome and its event in one transaction. `postpone(key, until, reason)`.
- `step_start`: one row each time a step handler starts (item, epoch, step, time).
- `spend`: id, item, source (`omega` or `tirion`), reserved and settled amounts in whole micro-dollars. A
  reservation belongs to one run and has a unique id. Reserve a positive cap before a run and settle the real
  amount after it; a zero cap is a `RangeError`. `spentMicros(shift)` counts an unsettled reservation in full,
  because money spent before a crash must not vanish. `reserve` checks atomically: settled amounts plus the cap
  above the budget throw `BudgetExceeded`; when only open reservations block the cap, it throws
  `Unavailable('Other work has reserved the rest of the budget', 60000)` instead.
  On a resume the caller may settle an open reservation with the amount that the tool itself recorded, or call
  `settleOpen(shift): { count, micros }` to settle all open reservations of that shift at their reserved amounts
  in one transaction. It returns their count and total reserved micro-dollars; repeating it returns zeros.
  Settling an individual reservation twice is an error.
- `event`: sequence, time, shift, level, kind, item, message, JSON data. Append-only: triggers refuse `UPDATE`
  and `DELETE`.

## src/durable/steps.ts
`runSteps({ item, epoch, steps, signal })` runs one epoch. A step is `{ id, run(prior, signal), reconcile? }`; both
return plain JSON (checked: a `Date` or an `Error` would come back from the journal as `{}`).

These outcomes of a step must never be confused:
- `throw new Verdict(evidence)`: the work was looked at and is not good. This is final. `evidence` is JSON.
- `throw new Unavailable(message, retryAfterMs?)`: a service was down. The step stays `started`, the start does not
  count, and `runSteps` returns `{ status: 'unavailable' }`.
- `BudgetExceeded` ends the step as `poisoned` without a retry or pause.
- Any other throw is a crash. It counts toward `maxStarts` (default 5), including a failed journal save or its
  event. Retry pauses are 1, 5, 15 and 30 seconds. After a crash reaches the limit, the `runSteps` loop allows
  exactly one more pass for that step id to reconcile and persist finished work. Another crash of that step ends
  as `{ status: 'poisoned', step, evidence }`, with the last error text. Rescue passes are tracked per step id.
An abort is passed on as an abort. The step stays `started`, and the start does not count.

How it is done. A trial before the code killed a small program at all 114 points of an item with three attempts.
`tests/durable-kill.test.ts` repeats this on the finished code at 60 points:
1. Plan the recovery with `staleAfterMs: 0`. When the plan has failed steps, return the stored verdict and do not run
   the epoch: Omega treats `failed` as final and throws when it is run again.
2. Pass `startedStepIds` (not `unsafeStartedStepIds`, which is empty when the clock went back) as
   `takeOverStepIds`. Use a claim lease of 24 hours: the instance lock already keeps other drivers out.
3. Omega stores every throw of a handler as `failed`, also an abort. So give it a thin wrapper around the journal
   whose `save` refuses a `failed` record unless the handler threw a `Verdict`.
4. Before a handler runs again after an earlier start, call `reconcile(prior)`. It returns the finished result when
   the work was already done (for example the commit is kept in the hub). Do this before looking at `maxStarts`, so
   that finished work can be adopted on the final rescue pass. If storing the adopted result crashes again,
   give up with its last reason rather than looping without a limit. Then record the start, then call `run`.
5. Results and evidence go through the redactor before Omega stores them.
6. Emit an event for each step: `started`, `finished`, `skipped` (replayed), `adopted` (reconciled), `verdict`,
   `unavailable`, `crashed`, with the start number (`start 2 of 5`) when it is not the first.

## src/durable/attempts.ts
`runAttempts({ item, max, write, prove, signal })` puts the attempts of one item into `runVerifiedTaskTree`.
- The journal is the only home of the attempt number: attempt `n` is used up when `write-<n>` or `prove-<n>` has a
  failed step. Continue with the first one that is not. Its feedback is the evidence of the last used attempt.
- When no attempt is left, return `exhausted` without calling the tree: Omega treats a limit of 0 as 1.
- `maxAttemptsPerNode` and `deadRouteThreshold` are the number of attempts left, `maxDepth` is 0. `solve` runs the
  epoch `write-<n>`, `certify` runs `prove-<n>`. They return, they never throw. `poisoned` and `unavailable` become the
  tree verdict `insufficient`, which ends the tree without another attempt.
- When the signal aborts, the tree rejects at once while a step is still running. Keep the promise of every running
  epoch and wait for it before returning, else the lock could be released with a coding agent still at work.
- Return `{ status: 'verified' | 'exhausted' | 'poisoned' | 'unavailable', attempts, evidence, results }`, and pass
  the tree's own events to `onTreeEvent`.

## src/durable/shift-log.ts
Appends readable summaries to `runs/night-shift.log`: `<local time with offset, seconds> <WORD> <text>`.
Use `localTimestamp`; pad the word to 8 characters. `WARN` and `ERROR` replace the word for warnings and errors.
The shift id is its local start time, such as `2026-12-22-2310`, with `-2`, `-3`, and so on on a collision.
Durable diagnostics, including `started`, `finished` and `skipped`, stay in the ledger, not this file.
The pipeline writes one timed result per executed step and human summaries of the night. Missing values are omitted.
Text goes through the redactor, and control characters and line breaks are escaped, so no input can forge a
line. After a crash the last line may be half-written: end it with a line break before appending, and never
rewrite the file. On a resume write `RESUME   RESUMING INTERRUPTED SHIFT <id>`, then one line per open, started item:
`RESUME   <change> continues at step <n> of <total> (<step>) of <epoch>, <k> finished steps will not run again`.
The numbers come from the journal. `resume` requires the caller's `maxAttempts`; `maxStarts` defaults to 5.
When the attempt or start limit has been reached, the banner says `no attempts left after <epoch>` or
`no starts left for <step>` instead of promising another try.
An advisory sequence counts succeeded, failed and all-starts-used steps as finished, saying `1 of 5 advisories finished`.
Use the same fewer-starts-first order as comparison, and name the next unfinished advisory in that order.
An empty advisory sequence prints no item line.

## src/durable/lessons.ts
`SqliteMemoryStore` in `.ripcord/lessons.sqlite`. `remember({ key, files, text })` looks for the same key first, so a
repeated call after a crash does not save it twice. `recall(files, limit)` returns lessons that share a file, newest
first, at most 3 of at most 400 characters, with their ids. Lessons are data for a prompt, not instructions: strip
control characters.

## Tests
Real files, real processes, scripted steps, no network. Keep them fast: start each child process once per case, and
run cases of one table at the same time, at most 4 processes together.
- **The kill test, table-driven:** a child process works on one item whose attempts are red, red, green. Each step
  writes a line before and after its effect. Kill it with `SIGKILL` at each of these points of each step: before the
  handler, inside it, after its effect but before it returns, and after it returned. Restart until it ends. The
  outcome, the attempt numbers, the feedback given to each attempt and the number of effects are equal to a run
  without a kill.
- A verdict is final, a crash is tried again, an outage costs neither an attempt nor a start, an abort leaves the
  step to the next start.
- A step that crashes every time ends as `poisoned`. A step whose effect was done on the last allowed start and then
  died is adopted.
- A second shift with the same item names runs everything again.
- A second process cannot take the lock; after `SIGKILL` of the holder it can.
- Two items at the same time never mix; a closed item stays closed; the event table refuses changes; the budget
  counts open reservations; a newer schema is refused; an exception inside a transaction leaves nothing behind.
- A forged log line (an item title with a line break and a fake `INFO`) stays on one line, and a torn last line
  is ended before the next entry.
