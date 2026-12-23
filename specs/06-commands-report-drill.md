# 06 Commands, morning report, drill

What people see. Read `specs/00-ripcord.md` first.

## src/index.ts and src/cli/
`ripcord <command>`, parsed with `parseArgs` from `node:util`. The npm scripts `shift:start`, `shift:status`,
`shift:report` and `drill` call `node dist/index.js`. `npm run build` compiles with `tsconfig.build.json` (only `src`,
`noEmit` off, output in `dist/`, the `.mjs` files included), and `prepare` runs it, so that `npm ci` leaves a program
that is ready to start. `bin` in `package.json` names `ripcord`.

| Command | What it does |
| --- | --- |
| `doctor` | checks Node, Git, `gh` and its sign-in, Tirion with a run that costs nothing, the model with one short call, the SonarQube project, free disk and memory, sleep and hibernation settings (warns, never changes them) |
| `start [--hours N] [--limit N]` | the night (spec 05). Starts the same shift again after a crash, without any flag |
| `status` | open shift, time left, each worker, counts by outcome, last 5 events. Works while a shift is running |
| `report [--shift id]` | writes the report again from the ledger |
| `find <file>:<line>`, `show <change>`, `undo <change> [--yes]` | see the design |
| `drill [--kill-at N]` | see below |

Exit codes: 0 fine, 1 failed, 2 wrong usage, 3 refused by a check, 130 stopped. Errors are one plain sentence with the
next step, and no stack trace unless `RIPCORD_DEBUG=1`.
For every command, a missing program prints `<name> was not found in PATH` and returns 1, including Git and process-listing tools in the drill. For an absolute name, use `<base name> was not found at its configured path` without its local folder. Separate a preflight reason from its remedy with a full stop unless it already ends with `.`, `!` or `?`.

**Supervisor.** `start` runs the night in a child process and starts it again when it dies without a clean end, at most 5
times in an hour. The parent does nothing else and does not load Omega. This was needed: on the build computer 2 of
230 process starts died with an out-of-memory error. When the parent is killed too, `ripcord start` picks the shift up
again. A person who kills the child sees the resume banner within seconds.
The supervisor computes the new night's end once and passes that exact ISO time to the child as the hidden
`night --until` argument. It must be in the future and at most 24 hours away. Resumes use the stored end instead.
While the lock is held with no open night, `status` shows the last ended night and its end time after
`Ripcord is running, but no night is open right now. This is the last one:`. With no stored night it still
says that no night is open yet. Whenever the lock is held, add `Ripcord is still working in this folder.`
The last log lines print a word only once when it is also the level, for example `WARN`, not `WARN  WARN`.
The output stays within 25 lines of 100 characters.
Only the supervisor repairs the last ended night without a report, with `--shift`; a failed repair prints one
line and does not prevent a new night. The crew does not search earlier nights for missing reports.

Before a new night, preflight and the crew load the same environment with `--limit` and `--hours` applied
by one shared function. The supervisor uses that environment to compute the duration too, so a valid `--limit` overrides an invalid stored environment limit.
Without either flag its environment value is unchanged.
Preflight compares the meter's crew-call reservation with the price of 150,000 input and
8,000 output tokens on the dearer of the two configured models. Refuse a limit that cannot pay that question,
show both computed amounts and the least total limit rounded up to whole dollars, or suggest fewer workers.
If the price exceeds the fixed per-question cap, suggest cheaper models instead of an ineffective larger limit.
GitHub, preflight and doctor share temporary-failure classification, including rate-limit 403 responses and EOF.
Preflight lets the night wait for those services; doctor describes the outage rather than advising another login.
A 5xx number is temporary only when introduced as a status by `HTTP`, `status`, `answered`, `returned` or `error:`;
pull request numbers and addresses alone are not outages.

Change queries prefer an original PR number. Without `#`, an unmatched number of at least seven digits is also
matched as a commit prefix, just like other hexadecimal commits, in show, undo and find's stored-card lookup.
When main moved, undo says `Main moved since that night. Running the suite on today's main, then on the merge, about 2 min.`
with the recorded duration estimate. Merge differences are refusals even when a test name resembles an outage.
Store the tested main with the confirmed merge in the ledger. A repeated undo compares the merge's first parent
with that stored main, not the night base. Without a matching record it exits 0 and says
`Already merged: <commit>. It is not known here whether this combination was tested.`

Before confirmation, undo reads published advisories live from `advisoriesFrom` (default `repo`) and compares them
with the shift's known ids. For older shifts with no stored ids, compare publication timestamps with the shift start.
New advisories are listed under `Published since that night:` with terminal-safe ids and summaries, followed by
`Check that this change did not fix one of them.` An unreadable list says `Published advisories: not known`;
no new ids says `Published advisories: none since that night` only when known ids were recorded.
Without an `advisories-known` event, a ready card says `Published advisories: that night did not compare them with its changes`,
refuses `--yes`, and requires the typed change name. Still list advisories published since the shift start. Every ready card also lists the shift's unchecked ids
under `Could not be compared with the changes that night:`. New, unreadable or unchecked advisories refuse `--yes`
on a ready card: a person must type its change name on an interactive terminal. Without those warnings, ready still accepts `--yes`.
For `brings_back`, accept exactly any one advisory id from the ` or `-joined list, then require the change name as before.
Show and find use the report's known flaw explanations for `crew` and `date`.
Doctor checks `Security advisories of <repo>`, counts published entries, and on a permanent failure advises
`Set advisoriesFrom in the target file to a repository you can read.`

On Windows, doctor reads both `STANDBYIDLE` and `HIBERNATEIDLE`. Name each enabled timer with its time
and the command that disables it; unreadable settings remain unknown, not disabled.

## src/report/
For `ready` and `unwitnessed` cards, each dropped commit whose card in the same report has a known flaw gets a linked `Look at this first:` warning directly after the answer, with its changed-line count and advisory id (or `merged from a private advisory fork`); claim its tests still pass only when the stored suite exists with zero failures, and keep `Also lost` in the details.
Both ready tables append ` (changes a security fix, read its card)` to those rollbacks' titles; derive this solely from report facts, including for old nights.
`runs/MORNING_REPORT.md` for people on GitHub, and `runs/morning-report.html`, one file without scripts or outside
resources. Both come from the same facts object, which is built from the ledger, the journal and Git. Nothing is
written by a model except the headline, which is checked. Git lookups are optional: a Git failure leaves
files kept and the base title unknown rather than losing stored cards. The base line then shows only the
commit. Aborts and errors other than Git failures still propagate.
When a closed change's facts file is unreadable, recover its final commit, pull request, witness and gate
from the journal as for an open change, and keep the unreadable-evidence note. Undo uses those same recovered
facts. If either the final commit or request is still missing, withhold that change's undo command everywhere
and explain which stored facts are missing. A person's pull request action is not a service outage.

Order of the report:
1. **RIPCORD, repository and night, headline and one sentence.** Count usable rollbacks, say how many Git alone could
   not do, and that nothing was merged. Four numbers follow immediately: ready, Git could not do, matches with Git,
   and spend with its estimate or lower-bound qualification. Then the warning about changes not to undo and the
   comparison sentence, once. When a missing comparison has no finished rollback, say
   `55 more had no turn or no finished rollback, so there was nothing to compare.` Keep `55 more were not compared.`
   for other reasons, and count the two reasons separately when both occur.
   Missing canary approval withholds ready announcements and undo commands everywhere, but never the unknown-cost warning.
   Beside the money say `1 run reported no cost and counts with an upper estimate.` or
   `N runs reported no cost and count with an upper estimate each.` The Spend row uses exactly the same count:
   `1 call had no known price and counts with an upper estimate` or `N calls had no known price and count with an upper estimate each`.
   Include interrupted calls settled at their reservations during resume, once each, as well as finished calls without prices.
   Count distinct reservation ids, not event rows: repeating a `cost-unknown` event before settlement or during recovery must not
   increase either report's count.
   Tirion uses its reservation cap; a crew call uses the highest price for that request, not necessarily the full reservation.
2. **The night**, only with recorded `spans?: { name: string; from: string; to: string }[]`. A self-contained inline SVG
   packs overlapping intervals into the fewest worker rows. Blue filled bars mean ready, grey outlines other outcomes;
   each links to its card and names the change and outcome in a title. Full local hours, restart lines and dated outage
   bands accompany an accessible text description. Scroll the chart, not the page, to keep bars at least 3 px wide.
   Markdown has an hour-by-hour table of finishes, ready finishes and events instead. Restart rows use the last
   sign of life as their hour and say `last sign of life 16:43, back at 16:45 (2 min later), 157 finished steps kept, 2 started again`,
   not the time of a kill. The SVG keeps the visible timing label short and puts the whole sentence in its title.
   Finished steps are counted only up to that restart, by change, epoch and step, without counting replays twice.
   Count `started again` only for interrupted steps with a later recorded start for the same change and step.
   Otherwise say `2 interrupted`, or both counts when only some started again.
   A recorded Ctrl+C stop says `stopped by hand`. Recovered nights count as restarts even after the planned end
   or during final reporting, so neither report claims no restarts or no crashes in those cases.
3. **Pull these if you must:** Change (number and title, linked), Git alone, Tests that notice, Undo it. Below 640 px
   HTML rows stack without sideways scrolling. At 640 px and above the command stays on one line and is
   selectable in one click. In both formats the Git alone cells say `could not`, `same result` or `different result`.
4. **Do not pull these:** `brings_back`, then `tangled` with dependencies, not orders. Omit the section when empty.
5. **No test would notice:** `unwitnessed`, only when present.
6. **3:40 AM confessions:** five conditional groups: What we got wrong, What we could not do, What we did not check,
   What was already broken, Where the time went. Use human descriptions of scope exclusions; unknown codes stay code.
   Group repeated events with a count and first and last times, or `at 16:59` when both are the same minute.
   Group all model overloads of the night together, including events without a change, without a change-name prefix:
   `The model server was overloaded 5 times at 16:59. Those changes waited and were tried again.`
   Count one refused operation once: use only durable step `unavailable` events at INFO level and ranking and headline warnings, not CLI annotations, closure reasons or other repeated messages.
   Ranking and headline overloads count too but do not claim changes waited. Omit that sentence when no real change was affected;
   say `the others waited` only when other affected changes exist. Keep the retry claim conditional on recorded later starts. At most 12 entries, then a count pointing to the log.
   Say which kinds of trouble were checked and absent, not which empty group headings exist.
   Where the time went names interrupted work: `2 min down across 1 restart at 2026-12-22 16:45, in the middle of #7388 (writing the rollback) and #7367 (taking back the test edits) (times may overlap).`
   An interrupted step has a start but no finished, verdict, unavailable, crashed, poisoned, adopted or crew-call-refused event before
   the resume. Use this same event scan for measured working time, not the open items in the resume payload.
   Use the live view's step words, including `testing Git's own rollback` for `witness`. Every pipeline step has words. Name only the step for survey, canary or final reporting work, and say
   `between two steps` when none was interrupted. List at most three interrupted steps, then `and N more`.
   Give each restart its own phrase, at most five; list further restarts in technical details with the same words,
   timing and kept-step counts.
   Check the complete event history before claiming no crashes: there must be no `crashed` event of any level and no restart.
   Group crashed steps in one line under What we got wrong, counting distinct item, epoch and step combinations; say which were run again and succeeded only with a later matching `finished` or `adopted` event.
   Claim an overloaded change was tried again
   only with a later recorded start for that change; otherwise say it was not tried again before the end.
   Scope exclusions come from the newest finished survey, not the sum of repeated full-window surveys.
   Failed attempts belong under What we got wrong only when the change ended ready. Wrong inspector objections
   and recorded events also belong there, without duplicate sentences. What we could not do copies the stored
   final sentence of each gave-up change without adding an attempt count or another explanation. Tangled changes
   belong under Do not pull these, not the confessions. Attempt reasons prefer the pipeline's refusal description
   from evidence, falling back to the stored reason only when no description exists. Do not print internal witness
   verdict shorthand as an explanation. Suite refusal descriptions count and name only damage entries with a test.
   For verdicts other than `unclear`, count only entries with a test and a kind other than `file`.
   Otherwise, entries of kind `file` say `the test file <file> did not end as it does today`, with
   `(and N more)` for other such files. An unclear result without file entries says
   `could not get a clear test result`, also replacing stored `Witness is unclear` shorthand.
   Group unchecked changes by reason with a count, for example `The night ended before their turn (110 changes)`.
   The short list names at most five per reason and the number of others. Technical details use the same headings,
   then one row per change without repeating its reason. Replacing the short card lists must preserve every other line of What we did not check,
   including all scope exclusions, in both formats. Cards keep the individual stored sentence:
   `Not checked: the night ended before its turn.` or, for started changes,
   `Not checked: the night ended before all checks finished.` Outcomes and counts use those same decisions.
   Crew call-cap refusals say `One question to the crew would have cost more than its cap of $1.00`,
   with the actual cap. Older stored reservation wording gets the same explanation without inventing a cap.
7. **What the crew learned:** lessons with the changes that used them, only when present. Lesson facts use plain
   `c-<10 hex>` change names, not shift keys or attempt labels. Name the source change and title first, then the stored
   lesson, including older `Earlier attempt: ... Later attempt: ...` text. Read lesson ids from the closed card's saved facts, including replayed plan results. When reconstructing from the journal, join unique lesson ids across all attempts. Keep raw lesson ids internal; do not print a `Lessons used` line on cards. Exclude crew call-cap refusals from this section
   and from new lessons: they say nothing about how to write a rollback. Add `The planner read it before #7217.` only
   when the lesson was supplied to the planner for another change; do not claim that it helped. Never print `Used by none`. Shortened unchecked lists put `, and N more, listed under "Not checked"
   in the technical details.` before the final full stop.
8. **The numbers:** a short SonarQube paragraph, small outcome table and label/value vital signs. Include pending
   results; leave out unknown durations rather than displaying a finished night. Derive aggregates in `summarize`.
9. **The cards:** folded, answer once, command, at most five tests and the count of more, lines to read and files kept.
   Closed technical details group How it was made, What was checked, Where it is, The change. Quote Tirion's words as
   unchecked, preserve evidence, and name missing fields once. Explain older lines removed and inspector coverage.
   Use a trace's stored total for lines left, not its shortened sample. Preserve recounts and SonarQube reanalysis
   counts in cards, counting only completed `sonar-reanalysis` events, not requests to start one. Group new lines by file as code in both report formats and in show and undo, at most 12 rows
   followed by `and N more`.
10. **How to check this report:** numbered show, real Git diff, log with shift, and undo commands, then evidence limits,
    recorded versions, and full commit ids in one folded table. Disallowed links are explained once at the end.

A dropped security fix is looked up in both finished cards and `pendingCards`, so a killed night still warns in the
report and in undo. Use `of a change that looks like a security fix` for date-only evidence, and `of the security fix`
for other evidence. Undo requires the selected night's facts and canary result and refuses `--yes` when this warning applies.

Known flaws use `flawText` in cards and warnings, so a private advisory fork is explained rather than named as
`Merge commit from fork`. For `crew`, the sentence is `Do not undo: this change fixed a published flaw.` and the
known flaw is `GHSA-... (the commit does not say so; our crew matched it with the advisory)`. For `date`, the sentence
is `Do not undo: this looks like a security fix.` and the known flaw is
`GHSA-a or GHSA-b (it reached main without a pull request, shortly before they were published)`.
Both remain `brings_back` with a draft pull request. List every `advisory-unchecked` warning under what was not checked. Warnings say `Do not undo <change> <title>: a known flaw comes back, <flaw>.`
Without a stored flaw, end after `comes back.` A dependency warning says
`That brings back a known flaw, <flaw>, so keep both.`, omitting the flaw detail when it is not stored.

Times use the runner's optional `utcOffsetMinutes`, falling back explicitly to UTC, independent of the rendering
computer's time zone. Use the shared `localTimestamp` formatter. Mention the zone once at the top. Shorten visible
commit ids to ten characters except in the checking section; keep full values in HTML title attributes. Remove a
trailing pull number from a title only when the same number already precedes it. Internal change ids belong only in
commands, technical details and card anchors. An open night says so; unknown repository names are not displayed.

Style: plain sentences, a little dry humour in the headline and the confessions, no emoji, no em dashes, no sales
words. Never "proven", "guaranteed", "safe". Escape everything that comes from the repository, in Markdown and in HTML.
HTML: near-black background, one blue, greys and muted red only for forbidden undos, system fonts, at most 880 px wide.
Use space and typography rather than boxes, tabular numerals, visible focus, text contrast at least 4.5:1, real headings
and table headers. Readable at 360 px and on paper with dark text on white and details open. Evidence remains escaped,
including SVG titles and links; no scripts, external resources or executable repository content.
Markdown literal backslashes are escaped too, including a title's final backslash before a link delimiter.

`REPORT_WEBHOOK_URL`: when set, post `{ text, counts, reportPath }` once, with a time limit of 10 seconds. A failure is a
line in the log and nothing more. The URL never appears anywhere.

## src/drill/
`ripcord drill` needs no key, no network and no installed Tirion. It must finish in under 90 seconds.
- It builds a small repository with a bare "remote" in `.ripcord/drill/<id>/`: a tiny HTTP-like router with tests, and
  about ten merged changes, one for each outcome, among them one that Git cannot undo and one that fixes an advisory.
- The stand-ins are real programs or local servers, started and stopped like the real ones: a Tirion that applies a
  recorded rollback after a short wait (and gets the first attempt wrong once), a SonarQube server that rejects the canary
  and one rollback, a `gh` that keeps pull requests in a file, scripted models. Include one stand-in published advisory
  for the existing security fix and a stand-in reader/checker answer without changing the expected outcomes.
- The rest is the real code: hub, folders, suites, witness, trace, journal, ledger, tree, report.
- `--kill-at N` makes the drill kill itself with `SIGKILL` at the N-th step, so that the next `ripcord drill` shows the
  resume. Without it, people can kill it by hand. A killed drill continues; a finished one starts new.
- Output goes to `.ripcord/drill/<id>/`. Every line says `DRILL`. It refuses to write to `runs/`.

## Tests
- Each command with a stand-in environment; `status` while a shift holds the lock; the supervisor restarts a child that
  dies and stops after 5 times.
- The report from a facts object with every outcome, as a stored snapshot in both formats; a title with Markdown, HTML and
  a script tag; an empty night; a night that was killed; numbers in the text equal the numbers of the ledger.
- `undo`: head moved, gate not OK, main moved with a red merge result, advisory not typed, everything fine.
- The drill from start to end, and killed at several points including the advisory comparison item; all give the same
  outcomes and never repeat a saved advisory step. Also interrupt after the third of several advisories and verify
  that the first three are not compared again.
