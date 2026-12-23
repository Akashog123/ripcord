# 03 Rehearsal: target, suite, witness, trace

Everything here is deterministic code with no model. It is the part that decides what is true. Read
`specs/00-ripcord.md` first. It uses `src/git/hub.ts` and `src/process/` from spec 01.

## src/target/target.ts
`loadTarget(file): Target`, validated with zod. A target file is trusted input from the owner, but its globs may not
leave the repository.

| Field | Meaning |
| --- | --- |
| `repo` | `owner/name` of the fork that Ripcord may push to |
| `cloneUrl` | optional, default `https://github.com/<repo>.git`; a local path is allowed for tests and the drill |
| `baseBranch` | default `main` |
| `source`, `tests` | glob lists; a file that matches both is a test |
| `testFiles` | globs of the files that are run, a part of `tests` |
| `runTest` | arguments for `process.execPath`; `{file}` and `{reporter}` appear once each. Include a time limit for each test. Never use `--test-force-exit`: on the real target it dropped 122 of 2,527 tests without a word |
| `checks` | list of `{ name, args }` for `process.execPath`, for example lint; `{deps}` is the folder that holds `node_modules` |
| `install` | arguments for npm |
| `skipTitles`, `skipFiles` | patterns for changes that are left out: releases, dependency updates, generated files |
| `flaw` | patterns that mark the fix of a published flaw, default `GHSA-…`, `CVE-…` and `Merge commit from fork` |
| `releasesFrom` | optional URL to read release tags from, because a fork often has none |
| `advisoriesFrom` | optional advisory `owner/name`, default `repo`; read published security advisories from this repository |
| `days`, `limit` | how far back to look, and how many changes at most |
| `sonarProject` | project key |

Match globs with `path.matchesGlob` on the forward-slash paths that Git prints.

## src/target/workspace.ts
`<TARGET_REPO_PATH>/hub.git`, and `deps/<hash>/node_modules` with the folders below `deps/<hash>/wt/`. Node finds
packages in a parent folder, so no change needs its own install and no link is needed.
`prepare(baseCommit)` installs once per hash of the manifest and lock file: write both into a temporary folder, run
npm there with install scripts off, then rename it. A killed install is never mistaken for a good one. The hash
includes the install arguments and the Node major version.

## src/changes/history.ts
`listChanges({ hub, base, target, now })` walks the first-parent history of the base commit, and the merged side of a
merge commit only when that merge is not itself a change (a merge of a long-lived branch such as `next`). A change is a
commit with one parent, or a merge of a pull request. Decide "merge" by the number of parents, never by the subject. Keep
a change when it is younger than `days` and touches at least one source file and at least one test file. Count
everything that is left out, by reason. Mark each commit seen before counting an oversized history entry, so reaching it through main and side history counts it only once. Read branch merges' side history and apply the ordinary exclusions first. Immediately before any Git call receiving a commit's paths, count every changed path, including documents and other files, plus one character per path; exclude totals above 16,000 as `too-large` to leave room on Windows command lines. A large branch merge remains `branch-merge`; a chore, old commit or root keeps its own exclusion.
This single survey cap also protects the later path-taking trace, restore and diff calls.
Return the name `c-<10 digits>`, pull request number or null, title, commit,
parent, merge or not, date, author name, files by role, `flaw` (the advisory id or the pattern that matched in the
message or in the added lines, else null), `releasedIn` (first tag that contains it, or null) and `packages` (true when
the undo would change a dependency block of `package.json`).
For a fork merge, join the first body paragraph's wrapped lines and use its first sentence without the final stop.
A list item starts its own paragraph. Titles longer than 100 characters end at a word and append ` ...`.
Keep the advisory value unchanged. In pull request text, `Merge commit from fork` means
`the one this security fix closed (GitHub merged it from a private advisory fork)`.
`flawFrom` is `message`, `code`, `crew`, `date` or null. The advisory comparison after the survey may fill an empty
flaw but never replace existing evidence. Join several matched GHSA ids with ` or `.

## src/changes/published.ts
Leave out published advisories older than 180 days before the oldest listed change. After the crew comparison,
`dateFlaws` marks only changes still without a flaw, with no pull request and only one parent, dated on the publication
UTC calendar day or at most 14 UTC days before it, regardless of the author's offset. Apply this only when at least
half of the listed changes have a pull request number. Exclude changes whose source files are all type declarations
(`.d.ts`, `.d.mts`, `.d.cts`). Normal pull requests, later follow-ups and direct commits 28 days before publication get no date match.
The crew can still match those changes from their source diffs.

## src/rehearse/reporter.mjs
A reporter for `node --test`, plain JavaScript, no imports besides `node:fs`. It appends one JSON line for each
`test:dequeue`, `test:pass`, `test:fail` and `test:summary` event to the file named by the environment variable
`RIPCORD_EVENTS`, with `appendFileSync`, so that everything before a crash is kept. Fields: type, name, nesting, file,
line, skip, todo, kind (`suite` or `test`), counts, failure type, message (at most 2,000 characters). This was tried on
the real target: when a failing assertion made a test process run out of memory, the last `test:dequeue` still named
the test that was running.

## src/rehearse/suite.ts
`runSuite({ folder, target, files?, concurrency, fileTimeoutMs, signal }): Promise<SuiteResult>`.
- Every test file runs in its own process through `runProcess`, with the reporter, `--max-old-space-size=512`, an empty
  home folder and `baseEnv`. Pass the absolute path of the file, so that leftovers can be found by path.
- For each file: `state` is `complete`, `hung` (time limit) or `crashed` (no summary, or a non-zero exit without a
  failed test); the tests with path (`parent > child`), line, occurrence number for equal paths, and status `pass`,
  `fail`, `skip` or `todo`; the test that was running when it stopped.
- A file that hits the time limit is ended. When it has a result for every test that the baseline knows in this file, it
  counts as `complete` with the note `did not exit`. Else it is `hung`, and every test without a result is `unfinished`,
  which counts as red. The undo of a fix for a hang looks like this.
- A parent that failed only because a child failed (`subtestsFailed`) is not a failure of its own.
- `complete` needs the counts of our records to equal the summary.
- After the run call `endProcessesUnder(folder)`.
- Sort files and tests, so that the order never changes a result. Default concurrency: half of the CPU threads,
  at least 2, at most 6. One suite runs at a time in the whole process: use a queue, because two at once make tests
  that depend on time fail.

## src/rehearse/baseline.ts
`measureBaseline` runs the suite twice at the base commit. `knownRed`: the same failure in both. `unstable`: different
results. A file that hangs or crashes in either run is left out, with the reason. The target is refused when more than 5
percent of its files are left out, or when no test passes.
`compare(suite, baseline, removed)` returns every difference that matters: a test that passed and now fails, is skipped
or is missing; a file that no longer completes; a known red test with a different kind of failure. Tests in `removed`
may be missing. When a missing test has a new name in the same file under the same parents, the numbers of one
validated `recounted` line may identify it: compare its new state against its old state, and name damage by the new
name. Each new test can match only one missing test. Without a recount in that file, names must match as before.
Unstable tests are ignored and listed. In run B, a complete file with a new `did not exit` note has no separate
file difference when `compareTests` finds a `fail` difference in that file: those failures explain the open process.
The failing tests remain damage. Without such a failure, the file difference stays.

## src/rehearse/revert.ts
`gitUndo({ hub, change, base, folder })` runs `git revert --no-commit`, with `-m 1` for merges, and returns `clean` or
`conflict` with the files by role. A conflict is read from the index (`ls-files -u`), not from the exit code. Any other
error is thrown. A result without source or test changes is `gone`, also when only documents would change.
Outside source and tests, files ending in `.md`, `.mdx`, `.markdown`, `.rst`, `.adoc` or `.txt` are documents, except
history and licence files named `CHANGELOG`, `CHANGES`, `HISTORY`, `RELEASES`, `RELEASE_NOTES`, `NEWS`, `LICENSE`,
`LICENCE` or `NOTICE` with or without an extension, in any case or folder. Cleanly undone documents stay undone and
are returned as `documents`. Conflicting documents and all other files outside source and tests keep today's version
and are returned as `kept`. Probe candidates and final commits include those documents. Before every rewrite, code
puts them in the folder and tells Tirion not to edit them; they are not editable files. Cards compute `kept` from files
of the change outside source and tests that equal today's version in the final commit.

## src/rehearse/trace.ts
Only source files count for `left`, `dropped` and `added`; documents are not judged.
For card losses, reserve surviving rows with the same blame origin and normalized text before matching the remaining rows by text. A removed copy belonging to the change cannot consume an older surviving copy's credit.
Documents in `change.files.other` that pass `isDocument` are allowed and excluded from line judgments. Documents the change did not touch remain in `outside`.
`traceOf({ hub, base, candidate, change })` compares `git blame -w` of the base commit and of the candidate commit:
- `left`: lines of the undone change that are still in the candidate, with file, line and text. Blank lines and lines
  with only brackets or punctuation do not count.
  Within one diff hunk, each removed row excuses one added row differing only by one trailing comma (ignoring spaces at the ends), both for retained change lines and for restored older lines in `notRestored` and `olderLost`.
  An equal line from a later commit excuses a retained change line only when that later line itself survives in the candidate and is an added row in the diff from the parent to the candidate.
  File headers occur before the first `@@` of each file; inside hunks, every row starting with `+` or `-` is source, including patch rows `+++new;` and `---old;`. Line numbers start at the hunk header's old and new positions.
- `dropped`: lines of other, newer commits that the candidate no longer has, counted by commit with its title.
- `added`: lines that are neither on the base commit nor in the version before the change. This is new code. The stored step keeps twenty rows and their full number in `addedCount`; cards show twelve rows and count all remaining rows. Older stored results without the number use the length of their stored list.
- `sameAsGit`: for a control change, whether every source file equals Git's own undo, and the diff when not.
This also was tried on two real rollbacks: 0 lines left, and "1 line from #6810 dropped", which was true.

## src/rehearse/witness.ts
Two runs decide whose test is whose. Guessing from the author of a line was tried on 42 real changes and was wrong for 4.
- **Run A:** today's tests on the rolled-back source.
- **Run B:** the tests with the change's edits taken back, on the rolled-back source.
Both are compared with the baseline (`compare`). For run B, first match each baseline test to an unused result test with the same name and the same origin of its own row (`git blame -w`), even when another result record carries the baseline's key. Tests from a loop on one row match by name first, then by order. Only when no result record has that name and origin may the baseline key select an unused result record. A match takes the result's parents, path and occurrence. Keep baseline keys distinct; an unmatched record whose key is taken by a match receives an unused occurrence so it remains a missing test. Parent names, depth and declaration positions do not establish identity. A known red record moves with its test, and its original state is compared, so a skipped, missing or failing child remains a difference. A missing declaration is allowed only when its own row no longer survives by origin and belongs to the change or to an omitted test. This permission extends to descendants only when no meaningful row of the missing parent's span survives, including children created by a helper outside that span. Keep declaration-key checks, including computed names. The live merge check uses the same baseline aliases.
`judge({ a, b, change, base, hub })` returns:
- `noticed`: tests that are new red in A and are not red in B. They are the witness. Also `added`: how many tests the
  change added, so that a card can say "13 of its 15 tests notice".
- `damage`: tests that are new red in B, with the change that wrote them: the newest commit in the lines of their
  top-level test (`git blame -w` on the base commit) when it is younger than the undone change (`later`), else `older`.
- `verdict`: `exact` (someone notices, no damage), `silent` (nobody notices, no damage), `tangled` (damage only in tests
  of later changes), `damaged` (an older test is red), `unclear` (a file did not finish and we cannot say why).
A hung or crashed file counts as red in the test that was running, when the reporter recorded it. Output that shows the
computer ran out of memory (`VirtualAlloc failed`, `Zone Allocation failed`, exit code 0xC000012D) is `Unavailable`,
never a red test.
`confirm` runs a file with damage again, alone. When it passes then, the test is unstable for this night, and it is
judged again. Skip run A's files that B shows to be equal: run A only needs the test files whose content differs between A
and B, because the source is the same.

## src/rehearse/own-tests.ts
Before planning or paying for a rollback, collect every path in Git's `files` and `conflicts` in all three roles,
plus `kept` and `documents`, each once. With no paths, stop before any trace. Otherwise `disputedFiles` follows all
files of the change (source, tests and other) from the change to the base with `followFiles`. A Git path is disputed
only when one of these holds:
- It is an original name of a source or test file whose traced current name is neither null nor that original name, even if another file now uses it.
- It exists in the base and is neither an original name nor a current name of any file of the change. A path in Git's
  `documents` counts here only when a source or test file of the change lost its trace or changed its name.
- It is the changed current name of a test of the change, but Git lists it in neither `files.tests` nor `conflicts.tests`.
For otherwise unexplained paths only, read base existence with one `git --literal-pathspecs ls-tree -r --name-only -z` call.
A path Git recreates that is absent from the base is accepted. So are an original name of a file later deleted,
a source file later moved into tests, and a clean rename that Git and the trace both follow.
The `revert` step keeps Git's state and conflicts and adds `disputed`, the disputed Git paths, sorted and unique.
With disputes it takes no snapshot and keeps no commit. The survey still counts Git's result. The `witness` step
refuses disputed files first with `Git's undo and the crew do not agree where a file of this change is now`, `file` naming
the first path and `files` all of them. This refusal precedes every plan and paid call.

`planTests({ hub, base, change })` says for each test file of the change: `restore` (nobody touched it since, so take the
version before the change, or delete it when the change added it), `merged` (Git's undo of this file is clean), or `edit`
(in conflict).
A test-file rename within the change is refused by planning and by `checkTests` when any commit after the change up to the base touches either name: `<new name>: this change renamed a test file that later work changed`.
`checkTests({ base, after, change, hub, baseline })` applies four whole-file rules to every planned test file the rollback touches, and to every `edit` file even when it equals today's file. A byte-for-byte exact planned Git undo is accepted directly, returning no added rows and reporting counted numbers as before. Follow later file renames. There are no block rules or fallback permissions.

**Rule 1, order.** Ignoring blank rows and indentation, the candidate is today's file with optional rows of the change and optional restored rows. A restored row must have a parent origin that disappeared in the change, and must stand between its old parent-origin neighbours. Every other row of today remains in order, with today's text or the exact text of its same-origin parent row, never a third form. Keep possible positions for repeated text rather than choosing a single greedy match. A failed match refuses the file. One exception permits a whole introduced test to disappear with later edits inside it, but only when its key is absent from the candidate. Its key must be new after the change. Its changed span may contain neither a meaningful parent-origin row nor any parent-origin row from a test the change removed. A closing bracket inherited from a parent test still declared after the change does not make the new test older. When the candidate still declares it, later rows remain required.

**Rule 2, depth.** Mask comments, strings, templates and regular expressions. In one pass per text, record each row's bracket depth at its start and whether any code remains after masking. A matched row of today may be no deeper in the candidate than the greater of today's depth and the depth of its same-origin parent row. A code row may not become comment or string text. Apply this comparison in the order matcher, independently of indentation or repeated opener text. Restoring a callback, condition or comment above a later assertion is allowed; enclosing that assertion is not.

**Rule 3, completeness by row.** Read the change's `git diff -w --unified=0` hunks. R is the meaningful removed rows whose origins did not survive the change, A is all added rows, and live is the rows of A whose origins still exist today. With nonempty A require at least `ceil(|R| * |live| / |A|)` rows of R. When A declares no test, first require in full the R rows of parent tests absent after the change, and apply the quota only to the remaining rows. With empty A require every R row, even when its neighbours were edited, except rows inside a test deleted later. A test is deleted later only when its full declaration key, including parents, exists after the change but not today, and none of the meaningful rows of its span after the change survives today by origin. A later rename alone is not a deletion. Count restored copies by text after reserving today's copies from other authors. A copy reintroduced by a later commit, with an origin in neither the parent nor the change, counts as restored only when the removed row's parent position is between that later row's parent-origin neighbours. Each later copy credits at most one removed row; all other later rows are reserved as foreign copies. Allocate copies to full hunks first, then partial hunks, preferring texts no other open hunk needs. An ambiguous allocation may conservatively refuse the candidate. Report `<file>: "<row>" stood here before this change and was not put back.`

**Rule 4, tests.** Every parent test still declared today, or renamed or removed by the change, must be declared in the candidate. Match by declaration key, or by name when a later commit renamed its enclosing describe. Exempt a declaration row when rule 3 asks for nothing there, or when it lies inside a test deleted later under rule 3's full-key and surviving-origin definition. Run this rule even when order matches. Decode literal titles and identify a readable computed template title by its expression's source text.

Before all four rules, a row changed by a later commit only by its trailing comma retains its introduced origin, using an unambiguous pair in the diff from the change to today. A candidate may add a trailing comma to a row. It may remove one only when the next nonempty candidate row starts with `]`, `}` or `)`. All other lost commas are refused, including a lost separator between `1,` and `-1,`.
A test file introduced by the change may be deleted only when every call of test or it today is a readable declaration introduced by the change. A computed call not introduced by the change prevents deletion, even after unrelated import edits.

Diagnostics identify the first candidate row that fits nowhere: `<file>:<line>: "<row>" is neither in today's file at this place nor a row that the change removed here.` When candidate rows fit but a foreign row is missing, report `<file>: "<row>" is not from the change and is missing.` When relaxing only depth makes the file match, report `<file>:<line>: "<row>" now stands inside a block or comment that did not contain it.` Lines refer to the candidate.

A shared line may be adjusted only when Git marked it inside this undo's conflict region and the change's own diff
edited that very line before later work overwrote it. The replacement must be today's text with only numbers changed,
or only words inserted by this change removed. Apply the same rule before the first test. Other edits stay refused.
Return every such adjustment in optional `recounted`, with file, line, old text and new text, together with the added
lines. Also report owned numeric lines restored exactly to their parent text, even when another hunk in the file conflicts; this reporting grants no additional edit permission. Normalize validated `recounted` edits before applying the four rules.

### Limits
When a change reached main twice, once directly and once inside a merged branch, `git blame` can name the other commit; its rows then count as someone else's, and the rollback is refused.
When a later author edits a one-line test that the change had renamed and rewritten, neither version is asked for.
When a change replaced an older test by another at the same place and a later author edited the new one, the rollback is refused, because code cannot tell a renamed test from a replaced one.
A later case added to a table or an inline list of a table-driven test can have an older author's test row, so a missing case counts as damage and the rollback is refused.
A later author's test with a title removed by the change, registered only under a condition that the undo turns off, can be taken for the older test of that title.
A second suite with the same title in one file, together with a later loop test with a computed title, can allow the missing loop test to be excused.

## Tests
- Recorded reporter output for nested failures, a skipped test, a todo test, a crash, a hang, tests that print fake
  events to standard output, five tests with the same name, names with `#`, `>` and quotes.
- A small Git repository made by the test, with merged changes of every kind: clean, in conflict, needed by a later
  change, noticed by no test, one whose undo makes a test hang, one whose undo breaks an older test, one whose own test is
  a new assertion inside an old test, one that changed a constant at the top of a test file, one that fixes an advisory,
  one that changes a dependency, one without a pull request number. Each gets the right verdict.
- `traceOf` finds a line that was left behind and a later line that was dropped, and ignores a change of indentation.
- `checkTests` refuses a file where another test was weakened, renamed or removed.
- `runSuite` leaves no process behind after a hang. An unstable test is never evidence. A test that turns from pass to
  skip is a difference.
- Keep the whole file set under 40 seconds.
