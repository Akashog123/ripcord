# 2 tested rollbacks waiting for a person

Git alone could not do 1 of them.

**Do not undo #7385 (CVE-2026-12345 comes back). #7384 needs #7401 undone first.**

Tirion matched Git's exact undo in 2 of 3 cases where Git could do it alone.

| Fact | Value |
| --- | --- |
| Worked | 2 h 14 min |
| Idle | 4 h 29 min |
| Restarts | 0 |
| Changes looked at | 8 |
| Left out | 6 |
| Spend | estimated $1.14 |
| Base | dddddddddd Keep abort handling after flush |
| Shift | 2026-05-02-2300 (harbor/web) |
| SonarQube test | rejected our planted bug, as it should |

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

## Pull these if you must

| Change | Git alone | Tests that notice | Undo it |
| --- | --- | --- | --- |
| [#7381 Keep named params on nested routers](<https://github.com/harbor/web/pull/8101>) | could not | test/router.test.ts: keeps nested route parameters | ripcord undo c-aaaaaaaaa1 |
| [#7382 Quote weak ETags consistently](<https://github.com/harbor/web/pull/8102>) | could, and we got the same | test/etag.test.ts: quotes weak entity tags | ripcord undo c-aaaaaaaaa2 |

## Do not pull these

CVE-2026-12345 comes back. Do not undo #7385 Reject encoded traversal in static files.

#7384 Flush streamed responses early cannot be undone alone. It needs #7401 Stop writes after abort undone first.

## No test would notice

#7383 Normalize response header casing. The casing undo matches Git, but no header test distinguishes it.

## 3:40 AM confessions

**What we got wrong**

- #7381 Keep named params on nested routers: attempt 1 failed. The newer prefix was removed. Attempt 2 passed. 2026-05-02 03:40 UTC: The first router attempt forgot that later code still has a job.
- #7384 Flush streamed responses early: attempt 1 failed. The later abort-handler test fails. We stopped there. The inspector raised an objection. lib/stream.ts:42: an aborted response writes again.
- #7385 Reject encoded traversal in static files: attempt 1 failed. Path traversal returns. We stopped there. The inspector raised an objection. The static-root boundary check is absent after the undo.
- #7386 Parse quoted cookie values: attempt 1 failed. One changed parser line remains. We stopped there. The inspector was ignored. The cookie response feels different, without a file or failing case.

**What we could not do**

- #7386 Parse quoted cookie values: One changed parser line remains. We stopped after 1 attempt.

**What we did not check**

- The model service was down when the body-buffer check was due: #7387 Bound request body buffering.
- The MIME database undo changes installed packages: aaaaaaaaa8 Update the MIME database.
- Left out 4 changes outside the time window, 2 changes over the nightly limit.

**What was already broken**

- Before we started: 415 tests in 28 files, lint and type check green.
- test/tls.test.ts: renews a short-lived certificate was already failing.
- test/stream.test.ts: closes a socket before timeout was unstable before we started.
- test/browser.test.ts was excluded. No browser on this worker.

**Where the time went**

- 17 min waiting for the model server, 54 min on attempts that failed, 2 min on attempts that were cut off, 4 h 29 min idle (times may overlap).

Nothing to confess about: restarts.

## What the crew learned

Keep the newer prefix. Learned from the first attempt at #7381, used in the second.

## The cards

<details class="card">
<summary>Tested rollback: #7381 Keep named params on nested routers</summary>

Tested rollback. The nested-router witness fails without the parameter fix.

<div class="command" tabindex="0"><code>ripcord undo c-aaaaaaaaa1</code></div>

Tests that notice this undo: test/router.test.ts: keeps nested route parameters

1 unstable test gave different results tonight and was not used.

Read these lines: lib/router.ts:84: return match.parent.params;

Not undone on purpose: docs/Reference/Reply.md

<details class="technical"><summary>Technical details</summary>

Attempt 1: failed; suite; The newer prefix was removed.; 9 min.

Attempt 2: passed; sonar; 13 min.

Suite: 412 tests passed; 0 failed; 1 known red; 2 skipped.

Tirion: session-1; 18 tool calls; 1 refused; 7 min; estimated $0.15.

Tirion's words, not checked by us: "Kept the later route prefix."

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 12.

Inspector: no objection.

The later mount prefix remains in lib/router.ts.

Internal name: c-aaaaaaaaa1.

Repository: harbor/web. Change: aaaaaaaaa1.

Written by Mina Chen, on main since 2026-05-01 19:01 UTC; first released in v5.2.1.

Git: conflict; conflicts: lib/router.ts.

Checks use base: dddddddddd.

Final commit: 1111111111.

Tested at 2026-05-02 00:12 UTC.

A new check takes 4 min.

Branch: ripcord/undo-router.

Trace id: trace-1.

Lessons used: Keep the newer prefix.

[Pull request #8101](<https://github.com/harbor/web/pull/8101>)

[SonarQube analysis](<https://sonarcloud.io/summary/new_code?id=harbor-web&pullRequest=7381>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7382 Quote weak ETags consistently</summary>

Tested rollback. The weak-ETag witness rejects the unquoted value restored by this undo.

<div class="command" tabindex="0"><code>ripcord undo c-aaaaaaaaa2</code></div>

Tests that notice this undo: test/etag.test.ts: quotes weak entity tags

<details class="technical"><summary>Technical details</summary>

Attempt 1: passed; sonar; 11 min.

Control: identical to Git's exact reverse patch.

Suite: 412 tests passed; 0 failed; 1 known red; 2 skipped.

Tirion: session-2; 18 tool calls; 1 refused; 7 min; estimated $0.15.

Tirion's words, not checked by us: "Restored ETag quoting without touching cache freshness."

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 7.

Inspector: no objection.

The freshness branch is unchanged in lib/etag.ts.

Internal name: c-aaaaaaaaa2.

Repository: harbor/web. Change: aaaaaaaaa2.

Written by Ravi Shah, on main since 2026-05-01 19:02 UTC; first released in v5.2.1.

Git: clean.

Checks use base: dddddddddd.

Final commit: 2222222222.

Tested at 2026-05-02 00:31 UTC.

A new check takes 3 min.

Branch: ripcord/undo-etag.

Trace id: trace-2.

[Pull request #8102](<https://github.com/harbor/web/pull/8102>)

[SonarQube analysis](<https://sonarcloud.io/summary/new_code?id=harbor-web&pullRequest=7382>)

</details>

</details>

<details class="card">
<summary>Rollback, but no test shows a difference: #7383 Normalize response header casing</summary>

Rollback, but no test shows a difference. The casing undo matches Git, but no header test distinguishes it.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

Attempt 1: passed; sonar; 11 min.

Control: identical to Git's exact reverse patch.

Suite: 412 tests passed; 0 failed; 1 known red; 2 skipped.

Tirion: session-3; 18 tool calls; 1 refused; 7 min; estimated $0.15.

Tirion's words, not checked by us: "Restored the original header spelling; the tests compare case-insensitively."

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 4.

Inspector: no objection.

Only the header-case helper changes, but coverage cannot tell the versions apart.

Internal name: c-aaaaaaaaa3.

Repository: harbor/web. Change: aaaaaaaaa3.

Written by Alex Rivera, on main since 2026-05-01 19:03 UTC; first released in v5.2.2.

Git: clean.

Checks use base: dddddddddd.

Final commit: 3333333333.

Tested at 2026-05-02 00:52 UTC.

A new check takes 2 min.

Branch: ripcord/undo-header.

Trace id: trace-3.

[Pull request #8103](<https://github.com/harbor/web/pull/8103>)

[SonarQube analysis](<https://sonarcloud.io/summary/new_code?id=harbor-web&pullRequest=7383>)

</details>

</details>

<details class="card">
<summary>Cannot be undone alone: #7384 Flush streamed responses early</summary>

Cannot be undone alone. The later abort handler depends on this flush.

Tests that notice this undo: test/stream.test.ts: flushes before the first streamed chunk

Also lost: 3 lines from #7401 Stop writes after abort.

Blocked by: #7401 Stop writes after abort.

#### Older lines lost

lib/stream.ts:42: if (!signal.aborted) write(chunk);

<details class="technical"><summary>Technical details</summary>

Attempt 1: failed; suite; The later abort-handler test fails.; 18 min.

Suite: 411 tests passed; 1 failed; 1 known red; 2 skipped.

Tirion: session-4; 18 tool calls; 1 refused; 7 min; estimated $0.15.

Tirion's words, not checked by us: "The reverse patch also removed the stream abort guard."

Trace: 0 lines of the original source change left.

Inspector: objection.

lib/stream.ts:42: an aborted response writes again.

Internal name: c-aaaaaaaaa4.

Repository: harbor/web. Change: aaaaaaaaa4.

Written by Jules Park, on main since 2026-05-01 19:04 UTC; first released in v5.2.2.

Git: conflict; conflicts: lib/stream.ts.

Checks use base: dddddddddd.

Final commit: 4444444444.

Tested at 2026-05-02 01:29 UTC.

A new check takes 5 min.

Branch: ripcord/undo-stream.

Trace id: trace-4.

Unknown: SonarQube.

</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: #7385 Reject encoded traversal in static files</summary>

Do not undo: a known flaw comes back. Undoing this restores traversal outside the static root.

Known flaw: CVE-2026-12345

Tests that notice this undo: test/static.test.ts: rejects a percent-encoded parent directory

ts:S2083: User-controlled path reaches the file reader. (lib/static.ts:71)

<details class="technical"><summary>Technical details</summary>

Attempt 1: failed; sonar; Path traversal returns.; 12 min.

Suite: 412 tests passed; 0 failed; 1 known red; 2 skipped.

Tirion: session-5; 18 tool calls; 1 refused; 7 min; estimated $0.15.

Tirion's words, not checked by us: "The static handler now admits the encoded parent segment; the gate rejected it."

Trace: 0 lines of the original source change left.

SonarQube: ERROR.

New lines judged: 8.

Inspector: objection.

The static-root boundary check is absent after the undo.

Internal name: c-aaaaaaaaa5.

Repository: harbor/web. Change: aaaaaaaaa5.

Written by Lena Ortiz, on main since 2026-05-01 19:05 UTC; first released in v5.2.0.

Git: conflict; conflicts: lib/static.ts.

Checks use base: dddddddddd.

Final commit: 5555555555.

Tested at 2026-05-02 02:01 UTC.

A new check takes 6 min.

Branch: ripcord/undo-static.

Trace id: trace-5.

[Pull request #8105](<https://github.com/harbor/web/pull/8105>)

[SonarQube analysis](<https://sonarcloud.io/project/issues?id=harbor-web>)

</details>

</details>

<details class="card">
<summary>We could not do it: #7386 Parse quoted cookie values</summary>

We could not do it. One cookie-parser line remains after the rewrite budget ran out.

No test is recorded as noticing this undo.

Git would write:

lib/cookie.ts:51: return scan(value);

This rollback has:

lib/cookie.ts:51: return scanQuoted(value);

#### Not restored

lib/cookie.ts:51: return scanQuoted(value);

<details class="technical"><summary>Technical details</summary>

Attempt 1: failed; trace; One changed parser line remains.; 15 min.

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Tirion: session-6; 18 tool calls; 1 refused; 7 min; estimated $0.15.

Tirion's words, not checked by us: "Could not separate the quoted-cookie scanner from its delimiter changes."

Trace: 1 line of the original source change left.

Inspector: ignored.

Inspector did not see the whole diff.

The cookie response feels different, without a file or failing case.

Internal name: c-aaaaaaaaa6.

Repository: harbor/web. Change: aaaaaaaaa6.

Written by Sam Okafor, on main since 2026-05-01 19:06 UTC; not released yet.

Git: clean.

Checks use base: dddddddddd.

Final commit: 6666666666.

Branch: ripcord/undo-cookie.

Trace id: trace-6.

Unknown: SonarQube, suite, test time, recheck duration.

</details>

</details>

<details class="card">
<summary>Not checked: #7387 Bound request body buffering</summary>

Not checked. The model service was down when the body-buffer check was due.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

Attempt 1: stopped; rewrite; Model service unavailable.; 2 min.

Internal name: c-aaaaaaaaa7.

Repository: harbor/web. Change: aaaaaaaaa7.

Written by Noor Ali, on main since 2026-05-01 19:07 UTC; not released yet.

Git: conflict; conflicts: lib/body.ts.

Checks use base: dddddddddd.

Trace id: trace-7.

Unknown: SonarQube, suite, inspector, Tirion, trace, branch, final commit, test time, recheck duration.

</details>

</details>

<details class="card">
<summary>Not checked: aaaaaaaaa8 Update the MIME database</summary>

Not checked. The MIME database undo changes installed packages.

No test is recorded as noticing this undo.

#### Outside the change

node_modules/mime-db/db.json

<details class="technical"><summary>Technical details</summary>

Internal name: c-aaaaaaaaa8.

Repository: harbor/web. Change: aaaaaaaaa8.

Written by Casey Liu, on main since 2026-05-01 19:08 UTC; not released yet.

Git: gone.

Checks use base: dddddddddd.

Unknown: SonarQube, suite, inspector, Tirion, trace, branch, final commit, trace id, test time, recheck duration.

</details>

</details>

## How to check this report

Repeat a check: ripcord show \<change>, then ripcord undo \<change>. The latter checks again before asking a person to merge.

Pinned base commit: dddddddddddddddddddddddddddddddddddddddd. Each card names the final commit and trace id when they were recorded.

Report written at: 2026-05-02T06:00:21+00:00 (local time with offset when recorded).

#7381 Keep named params on nested routers: original aaaaaaaaa1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; final 1111111111111111111111111111111111111111.

#7382 Quote weak ETags consistently: original aaaaaaaaa2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; final 2222222222222222222222222222222222222222.

#7383 Normalize response header casing: original aaaaaaaaa3aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; final 3333333333333333333333333333333333333333.

#7384 Flush streamed responses early: original aaaaaaaaa4aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; final 4444444444444444444444444444444444444444. Related commits: #7401 Stop writes after abort (bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb).

#7385 Reject encoded traversal in static files: original aaaaaaaaa5aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; final 5555555555555555555555555555555555555555.

#7386 Parse quoted cookie values: original aaaaaaaaa6aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; final 6666666666666666666666666666666666666666.

#7387 Bound request body buffering: original aaaaaaaaa7aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; final unknown.

aaaaaaaaa8aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa Update the MIME database: original aaaaaaaaa8aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; final unknown.

Started 2026-05-01 23:00 UTC; ended 2026-05-02 06:00 UTC; planned end 2026-05-02 06:00 UTC.

Spend note: Local price estimates, not a bill.

Canary: Known null dereference rejected.

Log: runs/night-shift.log (shift 2026-05-02-2300). Consult the shift journal and the trace named on each card; no file existence was checked by this report.

External effects, data migrations and published events are outside these checks. Installed package changes are not attempted. Nothing is merged by this report.
