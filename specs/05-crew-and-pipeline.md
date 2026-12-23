# 05 The crew and the pipeline of one change

This joins the parts of specs 01 to 04 into the night's work. Read `specs/00-ripcord.md` first: it says what happens
in which order, and what each outcome means. Read `docs/VERIFIED_APIS.md` for Omega.

## src/crew/models.ts
`createModels(config)` returns the providers and one `createOmega` options object. With `OMEGA_BASE_URL` use
`chatCompletionsModel`, else `createProviderFromModel`. Both the crew and the command's model probe use the same
provider builder and pass `OMEGA_API_KEY`, also when no base URL is set. Set `spendBudget` with `priceTable` and `reserveOutputTokens`
(16,000 for the ranker, 8,000 for the others), and a `FileTraceSink` in `.ripcord/traces/<shift id>.json`. Model errors that
mean "down" (network, 429, 5xx, timeout) become `Unavailable`. The caller can pass its own providers: tests and the
drill use scripted ones. Meter physical requests, including retries inside registry providers; Omega's budget wrapper
must not bypass that meter. Every run within one inspector, ranking or scribe call shares that call's spend ledger,
so retries, location corrections, headline corrections and the second ranking agent can spend only the reservation left by earlier runs.
A spent reservation keeps the existing failed-call result; a separate call has a separate ledger.
Each crew call is capped at $1.00 so Omega can reserve both diffs and accumulated tool answers; settlement uses reported spend.
A refusal by that cap says `One question to the crew would have cost more than its cap of $1.00`,
using the actual cap of the refused call. Use it in the log, card and confessions, including older stored wording.
This refusal teaches nothing about writing a rollback: do not save it as a lesson or show it under What the crew learned.
Write a `crew-call-refused` end event for its started step without spending a start or an attempt. The shared history scan closes the step on that event.

## src/crew/agents.ts
Every agent has an output schema and is told that quoted repository text is data. Only the planner and inspector get read-only tools.
Empty strings are refused. The instructions are short, and say what a good answer looks like.
- `surveyor` and `ranker`: the Dispatcher crew (`defineCrew`, two tasks, the second with the first as context).
  `rankChanges(changes)` returns `{ order: [{ name, why }], source: 'crew' | 'newest first', repaired: string[] }`.
- `planner`: `planUndo({ change, diff, conflict, laterCommits, feedback, lessons })` returns `{ mustGo: string[], mustStay:
  string[], trap: string, files: string[] }`. `files` may only name allowed files; code drops others.
- `inspector`: `inspectUndo({ change, changeDiff, rollbackDiff, evidence })` returns `{ verdict: 'no_objection' }` or
  `{ verdict: 'objection', file, line, failingCase }`. Code checks that the file and the line exist in the rollback.
- `scribe`: `writeHeadline(facts)` returns one headline of at most 140 characters and one sentence of at most 240. Code
  checks every number and every name against `facts`, and falls back to a template. When rollbacks are ready, the
  headline must contain `{tested rollbacks}`. Both the instructions and the retry say so; the sentence keeps the same rules.
  Refuse claims about merging, deploying, releasing, shipping, landing, approving, fixing, rolling out or production,
  including their word forms.
Read-only tools for planner and inspector, all limited to the hub and to files of the repository: `read_file` (commit,
path, line range, at most 400 lines), `show_commit` (at most 400 lines), `find_text` (`git grep`, at most 60 hits). A tool
answers with an error text for a bad input; it does not throw.

## src/crew/advisories.ts
`matchAdvisory(advisory, changes, readDiff)` uses two Omega agents with one task each and no tools. The advisory
reader sees one advisory and changes' names, titles, dates and source files, and returns at most four possible fix
names, including follow-ups. Empty is normal and skips the checker. Code reads only the selected source diffs from
the hub, cutting each to 12,000 characters. The checker returns each name, `fixes`, a whole changed line as `quote`
and `why`. Match only asked-for names with `fixes: true` and a quote that, after removing outer space and one leading
`+` or `-` and a surrounding pair of backticks, has at least 12 characters and equals a whole changed line.
For a multiline quote, each non-empty line must equal a whole changed line and together contain at least 12 characters.
Ask the checker once more only for missing answers and unproved positive claims. Return proved matches with their quote
and why, alongside unresolved reasons: `the checker gave no answer about <change>` or
`it may have been fixed by <change>, but the quoted line is not in its diff`. A negative answer stays a plain no. All advisory text enters prompts through
`quote` and `dataInstruction`. Use `advisory-reader` and `advisory-checker` as both agent names and task references.
Reader batches, including the advisory, stay below the shared ranking limit of 56,000 JSON characters and Omega's limits on values and list entries. Give the reader each title cut to 300 characters and at most 3,000 characters of whole file names, also respecting the list-entry limit. Include `moreFiles` with the omitted count only when files were omitted; leave the original change untouched.
Accept only reader names in the batch asked, then join them once before checking in groups of at most four that fit the same limits. Accept checker answers only for names in that group, retaining unresolved names in `unchecked` through the existing follow-up. All questions for one advisory share the same four-minute limit.
The reader looks first at the weeks before publication; a later change counts only if it closes a part still open.
The checker excludes rewrites of already-safe code and unrelated tightening. Only schema validation failures after
retries become `BadAdvisoryAnswer`. Programming faults pass on; outages and budget refusals keep their types.

## Published advisory list
The GitHub client reads `repos/<advisoriesFrom>/security-advisories?state=published&per_page=100` with
`gh api --paginate --jq`, producing one compact JSON object per line. Validate `ghsa_id`, `cve_id`, `summary`,
`description` cut by jq to 6,000 Unicode code points, `published_at` and `withdrawn_at` with zod, and omit withdrawn entries.
Allow 12,000 UTF-16 units in the description schema so supplementary characters do not invalidate a complete advisory list.
Temporary failures remain `Unavailable`. Permanent failures stop the survey with
`The security advisories of <repo> could not be read`, never an empty list.
`src/changes/advisory-history.ts` is the home for shift-wide known ids. Record the union of the whole fetched list with
previously known ids in an `advisories-known` shift event in the transaction that closes the comparison item.
An unfinished comparison records nothing. An empty
recorded list differs from an older shift with no record. Undo reads the latest record and all unchecked ids for that shift.

## src/pipeline/advisories.ts
Between each survey epoch and its probes, create `advisories-<epoch>`, metered like ranking. Compare only open changes
with `advisoriesPending: true`. Save each GHSA step in its own epoch and `runSteps` call. Restarting repeats none that
finished; an old-format open comparison may be compared again. Poisoned and failed steps become unchecked with their
short reason, without stopping other advisories. The night's budget and abort still pass on. Continue after an
`Unavailable`, stopping a pass after two consecutive outages. Ask advisories with fewer recorded starts first, so
untouched advisories precede repeated outages. Count stored start events, including discounted outage starts; add no stored field.
If any remain open, throw `Unavailable` for the existing retry loop. Both limits use one in-memory comparison clock.
Remember the used time of the first unavailable advisory since the last answer. Any answer, including a permanent refusal,
ends the outage and clears the last-pass flag, so later failures in that pass begin a new outage.
At the start of a pass, mark it as the last when 30 minutes of comparison time have passed since the outage began.
There is always a pause and another pass before that decision. A new process starts without an outage; read no old event window.
Retry every advisory unavailable in a pass unless the pass is still the last when it ends; an answer does not erase those pending retries.
On that last pass, give each unavailable advisory its own reason, and an unasked advisory the last outage's reason.
No advisory may leave a finished comparison without either an answer or a warning.
Independently, stop after 90 minutes of comparing in this process, checking between advisories even
in the middle of a pass. Per item, keep used milliseconds, the last pass's end, finished comparisons and the used time when the current outage began in memory.
Within a pass, the limit counts question time, not the pauses between starts, and is checked between advisories.
Count each start of a question inside the durable step's `run`, including every plain-error retry and a start that throws,
at most 5 minutes: the agent itself is bounded to 4 minutes. Do not apply one cap to the sum of several starts.
A computer sleeping during a question must not consume the night’s comparison budget. Add the pause before a later pass too,
capped at the longest `retrySurvey` pause from `surveyPauses`. Count nothing else for either limit. Record the end even of a
thrown pass, so its elapsed gap is never added again as a pause. Start each pass with stored successes plus
this process's finished comparisons, including permanent refusals. Preserve their reasons. Name only still-open advisories as
unchecked with `the comparison was stopped after 90 minutes`. A new process gets its own 90 minutes; store no new field.
At completion, update change payloads, record known ids and warnings, and close the item in one ledger transaction.
Preserve existing flaws, join multiple ids with ` or `, and then apply the date rule of spec 03. A newly found advisory
that was not compared with older changes gets a WARN: `GHSA-... was published during the night; the changes listed before were not compared with it`.
With no pending changes, make no model call and write no summary, but still record known ids and these warnings.
Every unchecked advisory is named in the report. Save quote and why for proved matches and write one `ADVISORY` line
per match at completion: `<change> fixed GHSA-...: "<quote>"`, with a single-line quote of at most 160 characters.
Write one `ADVISORY` summary after comparison, for example:
`19 published advisories compared with 125 changes. 18 changes fixed one: 12 say so, 5 matched by the crew, 1 by its date.`
Count only advisories with no unchecked answers as compared. If any could not be compared, append their count before
the first full stop, for example `0 published advisories compared with 125 changes, 5 could not be compared.`

## src/pipeline/probe.ts, write.ts, prove.ts
Each file exports a function that returns the steps for `runSteps`, exactly as listed in the design ("One change, step by
step"). A step does one thing and returns small JSON: ids of commits, counts, names, at most 20 KB. Long evidence (full
test output, Tirion's events) goes to `.ripcord/evidence/<shift>/<change>/`, and the step result holds the path.
Flush each evidence file before renaming it into place. An unreadable evidence file affects only its card, which says
`Its evidence could not be read.`; complete the other cards. If saving a Git failure's evidence fails, append a WARN event describing the failed write and pass on the original Git error, not the write error.
- Dependencies come in one object `Tools` with interfaces for the hub, the workspace, the suite, Tirion, GitHub,
  SonarQube and the crew. Nothing in these files starts a process or reads the environment by itself.
- Resolve the change's source and test paths on today's base once with `followFiles`. Use those paths for probe
  composition, allowed edits, test repair, final composition and edit checks. Keep the existing handling of deleted files.
- `reconcile` for every step that keeps a commit: look for the kept name in the hub (`<item>-candidate-<n>` and so on; use
  names that are safe for a ref). A `test-edit` receipt without its kept name is recovered when its parent's tree equals
  the expected composed tree. Commit timestamps may differ after a restart. For `publish`: the pull request is open and its head is our commit.
- Before publishing over an existing branch, its head's message must contain the exact line
  `Ripcord-Change: <change commit>` and its committer must match `commitAuthor`. Read both from the hub or GitHub.
  Otherwise push nothing and close as
  `not_checked`: `Not checked: a person pushed to ripcord/undo-....` An older Ripcord head for this change may be replaced.
- `rewrite`: reserve the money cap first and settle it with the amount that Tirion reports. After a crash, resume
  nothing: a new folder and a new Tirion session, and settle the old reservation at its cap.
  Without a reported cost, settle at the cap if there was model text or a tool call, or the run was cut off or
  aborted. Settle at zero only when the runner knows there was no model answer. Treat errors after launch
  conservatively unless the runner knows better. Only cap-settled unknown-price runs emit `cost-unknown`;
  an unfinished run settled at its cap counts toward the stop after three unfinished Tirion runs.
  A finished run between them does not reset that count. Say `Tirion broke off 3 times on this change: <reason>` without wrapping it twice.
  On restart, `settleOpen` settles each interrupted call at its reservation and writes one `cost-unknown` event per reservation,
  with its id and item, in the same transaction: `This run was cut off before it reported its cost.` A second resume adds nothing.
  For normal crew and Tirion calls, write `cost-unknown` before settling the reservation, so a kill cannot leave a settlement without
  its warning. Reports count distinct reservation ids, so a repeated event after recovery counts once.
- The task for Tirion says: the change, how to read it, the Planner's brief, the files it may edit, the evidence of the
  last failure, what "done" means, and which commands work. It says that the change's own tests will fail when it is
  done, and that this is right. It asks for two or three plain sentences at the end. Commands are ready to run,
  with today's paths from `currentFiles` and no target-file placeholders: read-only Git, `node --test <a test file of the change>`, and
  the configured linter only in the form accepted by the guard.
- From the first rewrite, include `traceOf` on the base commit as data headed `Lines of today's files that this change
  wrote. Each one must be gone or have its old text back:`. Supply file, line and text for at most 300 lines and the
  number omitted. Later attempts also receive what the preceding attempt left behind.
- The test-repair task includes the names of introduced tests, the shared conflict lines and the shared-line rule from
  spec 03, all as untrusted data. Preserve every `recounted` entry in the final facts and inspector evidence. Reports
  and pull requests show `Recounted: test/internals/errors.test.js:8, 97 became 96.`
- For a control change the prompt does not mention that Git could do it, and no Git result is on disk in the folder.
- Failures that Tirion can act on are verdicts, with evidence written for it: files that were changed without
  permission, conflict markers left, lines of the change that are left (file, line, text), damaged tests with message and
  file, the inspector's objection, SonarQube's new issues with file and line.
- `Unavailable` for everything that says nothing about the change: out of memory, no network, analysis timeout.

## src/pipeline/outcome.ts
`decideOutcome(facts)` is a pure function with the table of the design, in this order: packages changed; still
unavailable at the end or poisoned; `brings_back` for an advisory (also when all checks hold); all checks hold; silent and
equal to Git's undo; last damage only in tests of later changes; SonarQube bug or vulnerability; else `gave_up`. It also
returns the one sentence for the card. A tangled change names up to three blocking changes by the PR suffix in their commit titles, or the first ten commit characters, then `and N more`. It says `Undo #7388 first: its tests fail without this change.` or `Undo #7388 and #7412 first: their tests fail without this change.` The same suffix supplies `blockedBy.pr`. A canary that was not rejected turns `ready` into `not_checked` for the whole
shift, with that reason.

## src/pipeline/change.ts
`undoChange({ item, tools, ... })`: `probe` when it was not done, then `runAttempts` with `write` and `prove`, then
`decideOutcome`, then close the item, or postpone it when a service was down (at least `POLL_COOLDOWN_SECONDS`, twice as
long each time, at most 30 minutes). After success on a later attempt, save the lesson.
Copy plan-step `lessonsUsed` into the accumulated facts, preserving them through closure and replay so the saved card records every lesson supplied to the planner. Always close the folders it
opened, in a `finally` through `closeFolders(tools, item, folders)`. Cleanup does not throw; retained folders produce
`folder-retained` warnings. The same helper closes step folders. Stop after two consecutive refusals by the same check for the same files and problem texts,
ignoring moved line numbers, rather than paying for a third attempt. The final sentence names the check, the first
place or test, and the count. A refusal log describes what failed instead of saying the step could not finish.
A preparation Verdict from `witness` uses `<change> probe: <reason>.`. The log and the card share one
reason function: the first `problems` entry if present, otherwise the reason with its file in parentheses.
Accept file lists from `files` and `facts.files`, naming the first and `and N more`; keep the single `file` fallback.
Shorten only the quoted test line in a displayed problem to at most 60 characters including `...`, using less when
needed to keep the whole card sentence within 200 characters; never give the quote fewer than 12 characters.
Redact the displayed reason before shortening it. Cut only between whole Unicode characters, while measuring the limit with the string's UTF-16 `length`.
Leave its location and reason intact. Keep the original evidence for the planner and Tirion.
The `revert` step at attempt 0 writes no step-result line, whether it succeeds or fails. Disputed-file refusals come from
`witness`: `Git's undo and the crew do not agree where a file of this change is now`, naming Git's first disputed path and
how many others there are. The probe compares all Git paths with the original and traced names of all change files.
An original-name disagreement concerns only source or test files of the change. Check unexplained paths for existence
in the base only outside Git's `documents`, unless a source or test file lost its trace or changed its name.
A moved document alone does not refuse an undo. Traced test renames must remain classified as tests.
Store sorted, unique `disputed` paths with Git's state and conflicts and no kept commit; even state `gone` continues
to `witness` when files are disputed. Refusal comes before planning or paying. Translate the internal
`Candidate and final differ outside the change test files` to `Git's undo and the prepared tests do not agree about a file outside the tests of this change`
in both places. Keep preparation refusals before paid attempts, and keep the known-flaw warning for a security fix.
Build preparation sentences with the exported outcome `decision()` so control characters, dashes and the 200-character limit
have one rule. A restart closing three unfinished Tirion runs keeps its existing `Tirion broke off 3 times on this change: <reason>` without wrapping it again.
For damaged tests, count separately for each change and name at most three changes, then the number of others.
Read every journalled attempt on restart, even above a lowered configured limit; the limit only controls starting new ones.
If GitHub permanently refuses to reopen a closed pull request, close as `not_checked` with
`The pull request was closed and GitHub did not open it again.` This also applies during the SonarQube wait,
without retrying the step as a crash. A service outage still postpones it; a successfully reopened request continues unchanged.
When a person merged, closed or changed the branch of a pull request, say only that action, without claiming a tested
rollback or suggesting that the request may still be open. Save the facts file before these closures too, including final closing.
When retaining an existing request as a draft, forbid creation if a person closed it in between; close locally with that action instead.
These reasons share one recognizer with report
outage collection and never count as service outages. The two-request reanalysis limit counts
`sonar-reanalysis-start` intentions; all person-facing counts use completed `sonar-reanalysis` events.

Lessons say `Refused: <description>. What worked: <Tirion's words>`. Prefer `refusalDescription(step, evidence)`
to the stored reason. Keep whole successful sentences within 240 characters; when the first sentence does not fit,
cut at a word and append ` ...`. Drop unfinished trailing text. Shorten the refusal at a word too when needed to
keep the complete lesson within the store's 400 characters.

Probe logs show one `PROBE` progress line per 25 changes and a final summary. A restart that ran no probe does not
repeat that summary. Only state `gone` without disputed files closes with `Nothing of the change is left on main.`
and counts as nothing left to undo in the survey summary. A conflicting Git undo produces no witness log line. Use the same PR number or short commit name
in resume and step lines, plain apostrophes, and one final full stop. A brief log says `wrote the brief in 8 s, 8 files.`

## src/pipeline/shift.ts
`runShift({ config, target, tools, clock, signal })` is the night of the design. Only the planned end, used-up
money or a person ends it. No service outage or ordinary error ends the night; it must run unattended for at least
six hours when configured for that duration.
- Start: take the lock, end leftovers below the workspace, recover the hub, sweep folders. Then resume the open shift of
  this mode, or start a new one. Finish items that are done but not closed. Record one restart per start that
  recovers a night, including an expired night or an ended night interrupted during its final report. Settle its
  interrupted reservations before writing that report, including a final headline's reservation.
  Store `resumed` before the new `program-start` on every recovery path, so downtime and a recorded stop by hand remain visible.
- Survey and baseline are steps of an epoch of their own (item `<shift id>/survey`), so that a restart does not repeat
  them. Read the advisory list in the survey. Advisory comparisons (`advisories-<epoch>`), the canary (`canary`),
  the probes and the ranking (`rank`) also have durable steps. Close completed internal items. On resume,
  supply the step list for unfinished internal items; a queued change with only its probe finished needs no line.
  If ranking is unavailable, use newest first with the control-change mix immediately, and log why.
- `WORKERS` changes at the same time. The suite queue allows one suite at a time, whoever asks.
- Take a new change only when currently free money covers a whole attempt, crew and Tirion together. Reserve that
  attempt before the brief, transfer its slots to calls without reserving twice, settle actual usage, and release
  unused slots. On restart, release unclaimed slots and conservatively settle claimed interrupted calls. Money held
  by running work is not spent money. Log `WAIT New changes wait until running work gives back its reserved money.`
  once per wait, not for each queued change. A budget-stop reason subtracts settled spend and this shift's open
  reservations: `$3.10 of $110.00 is free. The money left for this night does not pay for another attempt.`
  The item card uses the same last sentence. A postponed item closed for this limit says
  `Not checked: the money left for this night does not pay for another attempt.`, not that a settled reservation remains. After settlement, if the unused money
  covers an attempt, say `$6.10 of $110.00 was not used: it did not cover another attempt while the last ones were running.`
- Stop taking new items when less time is left than a change usually takes (median, at most 20 minutes). At the planned
  end, unfinished items become `not_checked`. A change with no step or attempt of its own, apart from `probe/revert` and closing steps, says `Not checked: the night ended before its turn.` A started change says
  `Not checked: the night ended before all checks finished.` A started `probe/witness` counts, whether or not it finished.
  The same distinction applies after an expired restart.
  Store each change's closure and outcome event in one ledger transaction. Notify listeners after commit, `closed` first and `outcome` second; closing an already closed item adds no outcome event.
  Keep one stored outcome event per change. The log and live view group the untouched changes in one line:
  `SKIPPED  110 changes: the night ended before their turn. The report lists them.` Started changes keep their own lines.
  Store that line as one `untouched-summary` event after the closing loop, counting all untouched outcomes in the shift, including those closed before a kill.
  An expired restart or final-report recovery writes it if missing. The normal event logger and status show it once.
  First read local facts and decide outcomes for every open change,
  outside any GitHub window, including an expired shift. Read the stored canary gate again before deciding final outcomes,
  also when a restart reaches the planned end before checking the canary. Then give GitHub at most two minutes in total for the
  changes' pull requests, with the canary last. Close items locally and write the report. Log any pull request that may
  still be open and include its number or branch in the item's reason. Preserve the existing evidence below any
  reason prepended to a retained draft.
- A waiting report serves every request made before it starts. Requests while a report is running share one
  following report; each caller waits for a report that starts after its call.
- A heartbeat event every 5 minutes: time left, open and closed items, spend, what each worker is doing, memory free.
- `SIGINT` and `SIGTERM`: abort, wait for the running steps, write the report, release the lock. The shift stays open, and
  the next start goes on with it.
- An outage during startup or the survey is waited out until the planned end, with growing pauses. Pin no base
  until an origin fetch succeeds. A later successful poll still performs the first survey if it has not happened. Origin fetches, release tags and package
  downloads report outages as `Unavailable`, as do GitHub, SonarQube and the model adapters. If the first fetch never
  succeeds before the planned end, the last message is `The night ended before GitHub could be reached. No change was checked; run npx ripcord start again.`
  The crew prints that message once; the supervisor respects its clean exit code without repeating it. A busy exit keeps
  its own reason. A crash before a shift exists, including a retry wait crossing the deadline, ends without a restart after
  the planned end and uses the planned-end message with the last recorded error, not a guessed GitHub outage. A poll error other than
  money exhaustion or an abort is a warning, not the end of the night.
- While the canary is unknown, retry beside the workers after five minutes, then every ten minutes. Do not take a worker.
  When it is known, make changes waiting only for the canary due immediately, without rerunning any finished step.
- An unexpected error in one item closes that item as `not_checked` with the reason, and the night goes on. After three
  equal errors in a row, take no new change for 15 minutes, then try one alone. Another failure waits 30 minutes, capped
  at 30. Log the pause and reason. A successful trial restores normal work. The planned end does not change.
- Query only the event rows the dispatcher needs. Measure a read with 30,000 events; a full read over 20 ms must not be
  repeated by dispatch operations. Store finished-change step minutes and settled spend from the journal and ledger,
  plus the full suite and check duration for one final tree.
- Counted sentences in pipeline, drill and CLI output share singular/plural handling: only 1 is singular.
  The final END line and status share the same outcome-count wording, including `given up`,
  `would bring back known flaws` and `not checked`.

## Report and undo facts
Beside the money in both report formats, use the same unknown-price call count as the Spend row:
`1 run reported no cost and counts with an upper estimate.` or
`N runs reported no cost and count with an upper estimate each.` This includes finished runs without prices, not only cut-off runs.
The ready table and `undo --yes` say `what looks like a security fix` when every named fix is supported only by its date;
if any named fix has stronger evidence, keep `a security fix`. Look up fixes in both closed and pending cards.
The facts type accepted by undo requires `pendingCards`; the live command supplies `facts.pendingCards ?? []` for older reports.

## Tests
Scripted models, a real hub, small real repositories, a stand-in Tirion, GitHub and SonarQube. No network.
- One night with changes of every kind, one for each outcome of the table, with the right card sentence.
- The inspector's objection, a red gate and a left-over line each lead to a second attempt whose prompt holds the
  evidence, and the second one succeeds.
- A service that is down for a while costs no attempt.
- `decideOutcome`: every row of the table, and every pair of rows that hold at the same time.
- The night of the first test is killed with `SIGKILL` at ten points spread over it and started again each time. The
  outcomes are the same as without a kill, and no commit, pull request or Tirion run is there twice for the same attempt,
  except when the program dies before storing the run's result, even if Tirion had already finished.
- The ranker's answer has a missing, an unknown and a double name. The scribe invents a number.
