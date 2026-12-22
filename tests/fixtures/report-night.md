# 2 tested rollbacks are waiting, 1 of them beyond what Git can undo

Nothing was merged.

**2** ready · **1** Git could not do · **2 of 3** same as Git's own undo · estimated **$1.14**

harbor/web, night of 2026-05-01. Times are UTC (recorded offset missing).

[**Do not undo 1 of these changes: a known flaw would come back. 1 needs another undo first.**](#do-not-pull-these)

Tirion matched Git's exact undo in 2 of 3 cases where Git could do it alone.

## Pull these if you must

| Change | Git alone | Tests that notice | Undo it |
| --- | --- | --- | --- |
| [#7381 Keep named params on nested routers](<https://github.com/harbor/web/pull/8101>) | could not | test/router.test.ts: keeps nested route parameters | npx ripcord undo 7381 |
| [#7382 Quote weak ETags consistently](<https://github.com/harbor/web/pull/8102>) | could, and we got the same | test/etag.test.ts: quotes weak entity tags | npx ripcord undo 7382 |

<a id="do-not-pull-these"></a>

## Do not pull these

CVE-2026-12345 comes back. Do not undo #7385 Reject encoded traversal in static files.

#7384 Flush streamed responses early cannot be undone alone. It needs #7401 Stop writes after abort undone first.

## No test would notice

#7383 Normalize response header casing. The casing undo matches Git, but no header test distinguishes it.

## 3:40 AM confessions

**What we got wrong**

- #7381 Keep named params on nested routers: attempt 1 failed. The newer prefix was removed. Attempt 2 passed. 2026-05-02 03:40: The first router attempt forgot that later code still has a job.
- #7384 Flush streamed responses early: attempt 1 failed. The later abort-handler test fails. We stopped there. The inspector raised an objection. lib/stream.ts:42: an aborted response writes again.
- #7385 Reject encoded traversal in static files: attempt 1 failed. Path traversal returns. We stopped there. The inspector raised an objection. The static-root boundary check is absent after the undo.
- #7386 Parse quoted cookie values: attempt 1 failed. One changed parser line remains. We stopped there. The inspector was ignored. The cookie response feels different, without a file or failing case.

**What we could not do**

- #7386 Parse quoted cookie values: One changed parser line remains. We stopped after 1 attempt.

**What we did not check**

- The model service was down when the body-buffer check was due: #7387 Bound request body buffering.
- The MIME database undo changes installed packages: aaaaaaaaa8 Update the MIME database.
- 4 are older than the window.
- 2 above the limit for one night.

**What was already broken**

- Before we started: 415 tests in 28 files, lint and type check green.
- test/tls.test.ts: renews a short-lived certificate was already failing. test/stream.test.ts: closes a socket before timeout was unstable before we started. test/browser.test.ts was excluded. No browser on this worker.

**Where the time went**

- 17 min waiting for the model server, 54 min on attempts that failed, 2 min on attempts that were cut off, 4 h 29 min idle (times may overlap).

We also looked for crashes, and found none.

## What the crew learned

Keep the newer prefix. Learned from the first attempt at #7381, used in the second.

## The numbers

SonarQube rejected 1 rollback.

| Outcome | Changes |
| --- | --- |
| ready | 2 |
| needs other undos first | 1 |
| brings back a flaw | 1 |
| no test would notice | 1 |
| gave up | 1 |
| not checked | 2 |

| Fact | Value |
| --- | --- |
| Worked | 2 h 14 min |
| Idle | 4 h 29 min |
| Restarts | no restarts |
| Changes looked at | 8 |
| Left out | 6 |
| Spend | estimated $1.14 |
| Base | dddddddddd Keep abort handling after flush |
| Shift | 2026-05-02-2300 (harbor/web) |
| SonarQube test | rejected our planted bug, as it should |



## The cards

<details class="card">
<summary>Tested rollback: #7381 Keep named params on nested routers</summary>

<a id="c-aaaaaaaaa1"></a>

The nested-router witness fails without the parameter fix.

npx ripcord undo 7381

Tests that notice this undo:

- test/router.test.ts: keeps nested route parameters
- 1 unstable test gave different results tonight and was not used.

Read these lines: lib/router.ts:84: return match.parent.params;

Not undone on purpose: docs/Reference/Reply.md

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 9 min: The newer prefix was removed.

Attempt 2 passed all checks in 13 min.

Tirion: session-1; 18 tool calls; 1 refused; 7 min; estimated $0.15.

> Tirion's words, not checked by us: "Kept the later route prefix."

Lessons used: Keep the newer prefix.

**What was checked**

Suite: 412 tests passed; 0 failed; 1 known red; 2 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 12.

Inspector: no objection.

The later mount prefix remains in lib/router.ts.

Git: conflict; conflicts: lib/router.ts.

Tested at 2026-05-02 00:12.

A new check takes 4 min.

**Where it is**

Internal name: c-aaaaaaaaa1.

Repository: harbor/web. Change: aaaaaaaaa1.

Checks use base: dddddddddd.

Final commit: 1111111111.

Branch: ripcord/undo-router.

Trace id: trace-1.

**The change**

Written by Mina Chen, on main since 2026-05-01 19:01; first released in v5.2.1.

[Pull request #8101](<https://github.com/harbor/web/pull/8101>)

[SonarQube analysis](<https://sonarcloud.io/summary/new_code?id=harbor-web&pullRequest=7381>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7382 Quote weak ETags consistently</summary>

<a id="c-aaaaaaaaa2"></a>

The weak-ETag witness rejects the unquoted value restored by this undo.

npx ripcord undo 7382

Tests that notice this undo:

- test/etag.test.ts: quotes weak entity tags

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 11 min.

Tirion: session-2; 18 tool calls; 1 refused; 7 min; estimated $0.15.

> Tirion's words, not checked by us: "Restored ETag quoting without touching cache freshness."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 412 tests passed; 0 failed; 1 known red; 2 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 7.

Inspector: no objection.

The freshness branch is unchanged in lib/etag.ts.

Git: clean.

Tested at 2026-05-02 00:31.

A new check takes 3 min.

**Where it is**

Internal name: c-aaaaaaaaa2.

Repository: harbor/web. Change: aaaaaaaaa2.

Checks use base: dddddddddd.

Final commit: 2222222222.

Branch: ripcord/undo-etag.

Trace id: trace-2.

**The change**

Written by Ravi Shah, on main since 2026-05-01 19:02; first released in v5.2.1.

[Pull request #8102](<https://github.com/harbor/web/pull/8102>)

[SonarQube analysis](<https://sonarcloud.io/summary/new_code?id=harbor-web&pullRequest=7382>)

</details>

</details>

<details class="card">
<summary>Rollback, but no test shows a difference: #7383 Normalize response header casing</summary>

<a id="c-aaaaaaaaa3"></a>

The casing undo matches Git, but no header test distinguishes it.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 11 min.

Tirion: session-3; 18 tool calls; 1 refused; 7 min; estimated $0.15.

> Tirion's words, not checked by us: "Restored the original header spelling; the tests compare case-insensitively."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 412 tests passed; 0 failed; 1 known red; 2 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 4.

Inspector: no objection.

Only the header-case helper changes, but coverage cannot tell the versions apart.

Git: clean.

Tested at 2026-05-02 00:52.

A new check takes 2 min.

**Where it is**

Internal name: c-aaaaaaaaa3.

Repository: harbor/web. Change: aaaaaaaaa3.

Checks use base: dddddddddd.

Final commit: 3333333333.

Branch: ripcord/undo-header.

Trace id: trace-3.

**The change**

Written by Alex Rivera, on main since 2026-05-01 19:03; first released in v5.2.2.

[Pull request #8103](<https://github.com/harbor/web/pull/8103>)

[SonarQube analysis](<https://sonarcloud.io/summary/new_code?id=harbor-web&pullRequest=7383>)

</details>

</details>

<details class="card">
<summary>Cannot be undone alone: #7384 Flush streamed responses early</summary>

<a id="c-aaaaaaaaa4"></a>

The later abort handler depends on this flush.

Tests that notice this undo:

- test/stream.test.ts: flushes before the first streamed chunk

Also lost: 3 lines from #7401 Stop writes after abort.

Blocked by: #7401 Stop writes after abort.

#### Also removed

This undo also takes out 1 line that is older than the change.

lib/stream.ts:42: if (!signal.aborted) write(chunk);

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 18 min: The later abort-handler test fails.

Tirion: session-4; 18 tool calls; 1 refused; 7 min; estimated $0.15.

> Tirion's words, not checked by us: "The reverse patch also removed the stream abort guard."

**What was checked**

Suite: 411 tests passed; 1 failed; 1 known red; 2 skipped.

Trace: 0 lines of the original source change left.

Inspector: objection.

lib/stream.ts:42: an aborted response writes again.

Git: conflict; conflicts: lib/stream.ts.

Tested at 2026-05-02 01:29.

A new check takes 5 min.

**Where it is**

Internal name: c-aaaaaaaaa4.

Repository: harbor/web. Change: aaaaaaaaa4.

Checks use base: dddddddddd.

Final commit: 4444444444.

Branch: ripcord/undo-stream.

Trace id: trace-4.

**The change**

Written by Jules Park, on main since 2026-05-01 19:04; first released in v5.2.2.

Not recorded: SonarQube.



</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: #7385 Reject encoded traversal in static files</summary>

<a id="c-aaaaaaaaa5"></a>

Undoing this restores traversal outside the static root.

Known flaw: CVE-2026-12345

Tests that notice this undo:

- test/static.test.ts: rejects a percent-encoded parent directory

ts:S2083: User-controlled path reaches the file reader. (lib/static.ts:71)

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at SonarQube after 12 min: Path traversal returns.

Tirion: session-5; 18 tool calls; 1 refused; 7 min; estimated $0.15.

> Tirion's words, not checked by us: "The static handler now admits the encoded parent segment; the gate rejected it."

**What was checked**

Suite: 412 tests passed; 0 failed; 1 known red; 2 skipped.

Trace: 0 lines of the original source change left.

SonarQube: ERROR.

New lines judged: 8.

Inspector: objection.

The static-root boundary check is absent after the undo.

Git: conflict; conflicts: lib/static.ts.

Tested at 2026-05-02 02:01.

A new check takes 6 min.

**Where it is**

Internal name: c-aaaaaaaaa5.

Repository: harbor/web. Change: aaaaaaaaa5.

Checks use base: dddddddddd.

Final commit: 5555555555.

Branch: ripcord/undo-static.

Trace id: trace-5.

**The change**

Written by Lena Ortiz, on main since 2026-05-01 19:05; first released in v5.2.0.

[Pull request #8105](<https://github.com/harbor/web/pull/8105>)

[SonarQube analysis](<https://sonarcloud.io/project/issues?id=harbor-web>)

</details>

</details>

<details class="card">
<summary>We could not do it: #7386 Parse quoted cookie values</summary>

<a id="c-aaaaaaaaa6"></a>

One cookie-parser line remains after the rewrite budget ran out.

No test is recorded as noticing this undo.

Git would write:

lib/cookie.ts:51: return scan(value);

This rollback has:

lib/cookie.ts:51: return scanQuoted(value);

#### Not restored

lib/cookie.ts:51: return scanQuoted(value);

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the source trace after 15 min: One changed parser line remains.

Tirion: session-6; 18 tool calls; 1 refused; 7 min; estimated $0.15.

> Tirion's words, not checked by us: "Could not separate the quoted-cookie scanner from its delimiter changes."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Trace: 1 line of the original source change left.

Inspector: ignored.

Inspector did not see the whole diff.

The cookie response feels different, without a file or failing case.

Git: clean.

**Where it is**

Internal name: c-aaaaaaaaa6.

Repository: harbor/web. Change: aaaaaaaaa6.

Checks use base: dddddddddd.

Final commit: 6666666666.

Branch: ripcord/undo-cookie.

Trace id: trace-6.

**The change**

Written by Sam Okafor, on main since 2026-05-01 19:06; not released yet.

Not recorded: SonarQube, suite, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>Not checked: #7387 Bound request body buffering</summary>

<a id="c-aaaaaaaaa7"></a>

The model service was down when the body-buffer check was due.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 stopped at the rewrite after 2 min: Model service unavailable.

**What was checked**

Git: conflict; conflicts: lib/body.ts.

**Where it is**

Internal name: c-aaaaaaaaa7.

Repository: harbor/web. Change: aaaaaaaaa7.

Checks use base: dddddddddd.

Trace id: trace-7.

**The change**

Written by Noor Ali, on main since 2026-05-01 19:07; not released yet.

Not recorded: SonarQube, suite, inspector, Tirion, trace, branch, final commit, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>Not checked: aaaaaaaaa8 Update the MIME database</summary>

<a id="c-aaaaaaaaa8"></a>

The MIME database undo changes installed packages.

No test is recorded as noticing this undo.

#### Outside the change

node_modules/mime-db/db.json

<details class="technical"><summary>Technical details</summary>

**What was checked**

Git: gone.

**Where it is**

Internal name: c-aaaaaaaaa8.

Repository: harbor/web. Change: aaaaaaaaa8.

Checks use base: dddddddddd.

**The change**

Written by Casey Liu, on main since 2026-05-01 19:08; not released yet.

Not recorded: SonarQube, suite, inspector, Tirion, trace, branch, final commit, trace id, test time, recheck duration.



</details>

</details>

## How to check this report

1. npx ripcord show 7381

2. git diff dddddddddddddddddddddddddddddddddddddddd 1111111111111111111111111111111111111111

3. Log: runs/night-shift.log (shift 2026-05-02-2300). Open the shift journal and the trace named on the card.

4. <code>npx ripcord undo 7381</code> This checks everything again and asks before it merges.

External effects, data migrations and published events are outside these checks. Installed package changes are not attempted; this report checks no file existence and merges nothing.

Versions were not recorded.

Started 2026-05-01 23:00.

Ended 2026-05-02 06:00.

Report written at: 2026-05-02T06:00:21+00:00.

Spend note: Local price estimates, not a bill.

Canary: Known null dereference rejected.

<details><summary>Full commit ids</summary>

| Change | Commit |
| --- | --- |
| Base | dddddddddddddddddddddddddddddddddddddddd |
| #7381 Keep named params on nested routers: original | aaaaaaaaa1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa |
| #7381 Keep named params on nested routers: final | 1111111111111111111111111111111111111111 |
| #7382 Quote weak ETags consistently: original | aaaaaaaaa2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa |
| #7382 Quote weak ETags consistently: final | 2222222222222222222222222222222222222222 |
| #7383 Normalize response header casing: original | aaaaaaaaa3aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa |
| #7383 Normalize response header casing: final | 3333333333333333333333333333333333333333 |
| #7384 Flush streamed responses early: original | aaaaaaaaa4aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa |
| #7384 Flush streamed responses early: final | 4444444444444444444444444444444444444444 |
| #7401 Stop writes after abort | bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb |
| #7401 Stop writes after abort | bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb |
| #7385 Reject encoded traversal in static files: original | aaaaaaaaa5aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa |
| #7385 Reject encoded traversal in static files: final | 5555555555555555555555555555555555555555 |
| #7386 Parse quoted cookie values: original | aaaaaaaaa6aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa |
| #7386 Parse quoted cookie values: final | 6666666666666666666666666666666666666666 |
| #7387 Bound request body buffering: original | aaaaaaaaa7aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa |
| #7387 Bound request body buffering: final | not recorded |
| aaaaaaaaa8aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa Update the MIME database: original | aaaaaaaaa8aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa |
| aaaaaaaaa8aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa Update the MIME database: final | not recorded |

</details>
