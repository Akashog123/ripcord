# 06 Commands, morning report, drill

What people see. Read `specs/00-ripcord.md` first.

## src/index.ts and src/cli/
`ripcord <command>`, parsed with `parseArgs` from `node:util`. The npm scripts `shift:start`, `shift:status`,
`shift:report` and `drill` call `node dist/index.js`. `npm run build` compiles with `tsconfig.build.json` (only `src`,
`noEmit` off, output in `dist/`, the `.mjs` files included), and `prepare` runs it, so that `npm ci` leaves a program
that is ready to start. `bin` in `package.json` names `ripcord`.

| Command | What it does |
| --- | --- |
| `doctor` | checks Node, Git, `gh` and its sign-in, Tirion with a run that costs nothing, the model with one short call, the SonarQube project, free disk and memory, the sleep setting (warns, never changes it) |
| `start [--hours N] [--limit N]` | the night (spec 05). Starts the same shift again after a crash, without any flag |
| `status` | open shift, time left, each worker, counts by outcome, last 5 events. Works while a shift is running |
| `report [--shift id]` | writes the report again from the ledger |
| `find <file>:<line>`, `show <change>`, `undo <change> [--yes]` | see the design |
| `drill [--kill-at N]` | see below |

Exit codes: 0 fine, 1 failed, 2 wrong usage, 3 refused by a check, 130 stopped. Errors are one plain sentence with the
next step, and no stack trace unless `RIPCORD_DEBUG=1`.

**Supervisor.** `start` runs the night in a child process and starts it again when it dies without a clean end, at most 5
times in an hour. The parent does nothing else and does not load Omega. This was needed: on the build computer 2 of
230 process starts died with an out-of-memory error. When the parent is killed too, `ripcord start` picks the shift up
again. A person who kills the child sees the resume banner within seconds.

## src/report/
`runs/MORNING_REPORT.md` for people on GitHub, and `runs/morning-report.html`, one file without scripts or outside
resources. Both come from the same facts object, which is built from the ledger, the journal and Git. Nothing is
written by a model except the headline, which is checked.

Order of the report:
1. **Headline and one sentence.** Then the vital signs in one line each: hours worked, idle time, restarts, changes in
   scope and left out, spend, base commit, SonarQube canary rejected or not.
2. **The numbers:** tested rollbacks, of these how many Git could not do; the control group (`Tirion matched Git's exact
   undo in N of M`); rejected by SonarQube; repaired on a later attempt.
3. **Pull these if you must:** a table of ready rollbacks. Change, title, written because of, tests that notice, pull
   request.
4. **Do not pull these:** `brings_back`, then `tangled` with the names of what must go first.
5. **No test would notice:** `unwitnessed`.
6. **3:40 AM confessions:** what went wrong, in plain words and with numbers: `gave_up` with the reason, `not_checked`,
   crashes, outages, objections of the inspector that were right and wrong, time wasted, known red and unstable tests of
   the base commit. When there is nothing, say which kinds of trouble were looked for.
7. **What the crew learned:** the lessons, with the change that used them.
8. **The cards,** one after the other, folded with `<details>` in Markdown.
9. **How to check this report:** the commands to repeat one rollback, the log file, the trace file, the commit.

Style: plain sentences, a little dry humour in the headline and the confessions, no emoji, no em dashes, no sales
words. Never "proven", "guaranteed", "safe". Escape everything that comes from the repository, in Markdown and in HTML.
HTML: near-black background, one blue, system fonts, readable at 360 px and on paper, tables scroll by themselves, real
headings and table headers.

`REPORT_WEBHOOK_URL`: when set, post `{ text, counts, reportPath }` once, with a time limit of 10 seconds. A failure is a
line in the log and nothing more. The URL never appears anywhere.

## src/drill/
`ripcord drill` needs no key, no network and no installed Tirion. It must finish in under 90 seconds.
- It builds a small repository with a bare "remote" in `.ripcord/drill/<id>/`: a tiny HTTP-like router with tests, and
  about ten merged changes, one for each outcome, among them one that Git cannot undo and one that fixes an advisory.
- The stand-ins are real programs or local servers, started and stopped like the real ones: a Tirion that applies a
  recorded rollback after a short wait (and gets the first attempt wrong once), a SonarQube server that rejects the canary
  and one rollback, a `gh` that keeps pull requests in a file, scripted models.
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
- The drill from start to end, and killed at five points; both give the same outcomes.
