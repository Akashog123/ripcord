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
everything that is left out, by reason. Return the name `c-<10 digits>`, pull request number or null, title, commit,
parent, merge or not, date, author name, files by role, `flaw` (the advisory id or the pattern that matched in the
message or in the added lines, else null), `releasedIn` (first tag that contains it, or null) and `packages` (true when
the undo would change a dependency block of `package.json`).
For a fork merge, join the first body paragraph's wrapped lines and use its first sentence without the final stop.
A list item starts its own paragraph. Titles longer than 100 characters end at a word and append ` ...`.
Keep the advisory value unchanged. In pull request text, `Merge commit from fork` means
`the one this security fix closed (GitHub merged it from a private advisory fork)`.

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
Both are compared with the baseline (`compare`). `judge({ a, b, change, base, hub })` returns:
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
`planTests({ hub, base, change })` says for each test file of the change: `restore` (nobody touched it since, so take the
version before the change, or delete it when the change added it), `merged` (Git's undo of this file is clean), or `edit`
(in conflict).
`checkTests({ base, after, change, hub, baseline })` checks two whole-file rules. Ignore blank rows and trailing commas.

**Rule A, order.** The candidate is today's file, in which rows of the change may be missing, and rows that the change removed stand again between the neighbours they had in the parent. Every other row of today is there, in order, with either today's text or the text of that exact parent-origin row. No third form is allowed. Use blame origins for the bounds and a set of possible positions for repeated text. A later edit that only adds or removes a trailing comma preserves a row's ownership.

**Rule B, completeness.** For each hunk of the change, let R be the removed parent rows and A the added rows. When every row of A still exists today by origin, every meaningful row of R must return, except rows whose origins survived in the version right after the change: those rows were not removed. When A is empty, require R only if both direct parent neighbours survive today. When a later commit rewrote or removed an added row, that hunk asks for nothing. Count by text: the candidate must contain at least today's foreign count plus the required count. Normalize validated `recounted` edits as for Rule A, and ignore trailing commas. Report `<file>: "<row>" stood here before this change and was not put back.` Check this for every non-exact candidate, even when Rule A holds.

A removed row requires its nearest less-indented parent opener when that opener was also removed, and its next meaningful parent row when that row is more indented and was removed. A restored condition or loop absent from today's block may enclose only its parent's more-indented rows. It cannot wrap a later assertion.

When Rule A and these structural constraints hold, skip block preservation and foreign-line checks. Otherwise use the block rules and their messages: preserve foreign rows in order, borrowing removed rows only from that block's parent or matched earlier name. Text outside tests uses only the parent's outside rows. A block without a parent cannot borrow rows. Git's exact planned result is accepted directly, returning no added rows and reporting counted numbers as before. A test that the change removed or renamed must be back in every candidate. Follow later file renames without granting ownership of later body edits. A newly added test file may be deleted when every test today was introduced by the change, even after later import edits.
Decode literal titles; identify a computed title by its name expression's source text. A unique computed title does not
make its neighbours strict. Duplicate computed titles and declarations made in loops or unmatched helpers use the
line-based rule only for their own blocks. A test introduced by the change belongs to it through its last line and the
following blank line, regardless of blame alignment or later edits inside that test. It may be removed whole, including later edits inside, unless it renamed an earlier test. When its declaration was introduced by the change, walk today's blocks and the parent's in order to match a parent declaration absent from both the change and today at that place. Use each parent declaration at most once, and match it only when a row of today's block still has an origin in that parent block. Wholly new replacement tests are not renames. That earlier test must remain, and its candidate block is checked against today's block even if every row of today's block belongs to the change. A test
that existed before the change or was added later may not disappear. No new test may appear unless the change removed it.

A shared line may be adjusted only when Git marked it inside this undo's conflict region and the change's own diff
edited that very line before later work overwrote it. The replacement must be today's text with only numbers changed,
or only words inserted by this change removed. Apply the same rule before the first test. Other edits stay refused.
Return every such adjustment in optional `recounted`, with file, line, old text and new text, together with the added
lines. Also report owned numeric lines restored exactly to their parent text, even when another hunk in the file conflicts; this reporting grants no additional edit permission. Problems name the file and, for an edited block, its line in the candidate.

### Limits
When a change reached main twice, once directly and once inside a merged branch, `git blame` can name the other commit; its rows then count as someone else's, and the rollback is refused.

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
