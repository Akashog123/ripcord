# 3 tested rollbacks are waiting, 1 of them beyond what Git can undo; this night is still open

This night had not ended when this report was written, at 07:40.

Nothing was merged.

**3** ready · **1** Git could not do · **2 of 2** same as Git's own undo · spent so far (estimated) **$0.53**

Akashog123/fastify, night of 2026-12-22. Times are UTC+05:30.

## The night, hour by hour

| Hour | Changes finished | Of these ready | What else happened |
| --- | --- | --- | --- |
| 2026-12-22 07:00 | 3 | 3 |  |

Tirion matched Git's exact undo in 2 of 2 cases where Git could do it alone.

## Pull these if you must

| Change | Git alone | Tests that notice | Undo it |
| --- | --- | --- | --- |
| #6845 fix: clear trailer state when removing all trailers | could not | test/reply-trailers.test.js: remove all trailers should behave like no trailers were registered and 1 more | npx ripcord undo 6845 |
| #7381 fix(404): route unknown HTTP/2 methods to the not-found handler | could, and we got the same | test/http2/unknown-http-method.test.js: encapsulated not-found handler and 2 more | npx ripcord undo 7381 |
| #7380 perf: do not read req.headers in the route handler | could, and we got the same | test/request-headers-lazy.test.js: does not read the request headers for a route that does not use them | npx ripcord undo 7380 |

## 3:40 AM confessions

**What we did not check**

- 98 changes touch no source file and were left out.
- 32 changes are releases, chores or earlier reverts and were left out.
- 12 changes change no test and were left out.
- 7 changes are merge commits and were left out. Their parts were looked at one by one.
- 52 changes are older than the window and were left out.

**What was already broken**

- Before we started: 2527 tests in 203 files, lint green.
- Already failing before we started: fastify instance should contains listeningOrigin property (IPv6) (test/fastify-instance.test.js), missing method from http client (test/http-methods/custom-http-methods.test.js).

We also looked for wrong objections, crashes, outages and excluded files, and found none.

## The numbers

SonarQube judged 3 rollbacks and rejected none.

| Outcome | Changes |
| --- | --- |
| ready | 3 |
| needs other undos first | 0 |
| brings back a flaw | 0 |
| no test would notice | 0 |
| gave up | 0 |
| not checked | 0 |

| Fact | Value |
| --- | --- |
| Restarts | no restarts |
| Changes looked at | 3 |
| Left out | 201 |
| Spend | $0.53 estimated |
| Base | ae312eea4e Tell SonarQube Cloud which folders are source and which are tests |
| Shift | small (Akashog123/fastify) |
| SonarQube test | rejected our planted bug, as it should |



## The cards

<details class="card">
<summary>Tested rollback: #6845 fix: clear trailer state when removing all trailers</summary>

<a id="c-7299a57d3f"></a>

2 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 6845

Tests that notice this undo:

- test/reply-trailers.test.js: remove all trailers should behave like no trailers were registered
- test/reply-trailers.test.js: remove all trailers

#### Also removed

This undo also takes out 1 line that is older than the change.

The inspector saw it and had no objection.

- lib/reply.js:1156: } else {

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_7d86d0e00785443b; 11 tool calls; 3 refused; 1 min; estimated $0.12.

> Tirion's words, not checked by us: "Resolved lib/reply.js to restore unconditional trailer-header setup while preserving HTTP/2 handling and later stream completion fixes. The tricky part was combining both conflict sides without reverting independent work; no conflict markers remain, and no other files were edited. Trailer tests passed 22/24, with the two expected rollback failures; nothing was committed. The authorized undo is complete in lib/reply.js, preserving the later HTTP/2 and stream-completion fixes. Tests show 22 passes and two expected failures because removed trailers now retain an empty Trailer header; making..."

**What was checked**

Suite: 2516 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: conflict; conflicts: lib/reply.js, test/reply-trailers.test.js.

Tested at 2026-12-22 07:13.

**Where it is**

Internal name: c-7299a57d3f.

Repository: Akashog123/fastify. Change: 7299a57d3f.

Checks use base: ae312eea4e.

Final commit: c059a472d7.

Branch: ripcord/undo-7299a57d3f.

Trace id: trace_11e9aeca-d78f-41cd-9855-9db5dc214c67.

**The change**

Written by Ram, on main since 2026-08-03 19:07; first released in v5.11.3.

Not recorded: recheck duration, inspector text.

Pull request #3

</details>

</details>

<details class="card">
<summary>Tested rollback: #7381 fix(404): route unknown HTTP/2 methods to the not-found handler</summary>

<a id="c-af612e69ae"></a>

3 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 7381

Tests that notice this undo:

- test/http2/unknown-http-method.test.js: encapsulated not-found handler
- test/http2/unknown-http-method.test.js: root not-found handler
- test/http2/unknown-http-method.test.js: http UNKNOWN_METHOD request

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_482ab1783c349dc9; 14 tool calls; 3 refused; 1 min; estimated $0.07.

> Tirion's words, not checked by us: "Removed only the import and unknown-method dispatch block from lib/four-oh-four.js, preserving the later prototype-linked context and onSend behavior. The delicate part was retaining that independent work; nearby 404 tests passed, while the change’s HTTP/2 tests failed as expected. Only the allowed file changed, patch checks passed, and nothing was committed. The rollback is complete in lib/four-oh-four.js, preserving the live 404 context and route-specific onSend. Nearby 404 tests passed; the HTTP/2 tests fail because they require the deliberately removed behavior, so fixing them would..."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2516 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-22 07:11.

**Where it is**

Internal name: c-af612e69ae.

Repository: Akashog123/fastify. Change: af612e69ae.

Checks use base: ae312eea4e.

Final commit: d1434c0d7f.

Branch: ripcord/undo-af612e69ae.

Trace id: trace_17f6bc6e-224d-4569-8474-eafb5bab375a.

**The change**

Written by Matteo Collina, on main since 2026-12-18 15:27; not released yet.

Not recorded: recheck duration, inspector text.

Pull request #2

</details>

</details>

<details class="card">
<summary>Tested rollback: #7380 perf: do not read req.headers in the route handler</summary>

<a id="c-81778e138f"></a>

1 test notices it, the other 2,525 give the same result as today.

npx ripcord undo 7380

Tests that notice this undo:

- test/request-headers-lazy.test.js: does not read the request headers for a route that does not use them

Left as it is on purpose: docs/Reference/Request.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_f930373c71e79e26; 13 tool calls; 3 refused; 2 min; estimated $0.09.

> Tirion's words, not checked by us: "Undid all four source optimizations in only the allowed files, preserving later work; no conflicts or commit were introduced. Verification passed 66 tests, with only the expected lazy-header test failing; lint tooling discovery was blocked. The main care was moving accept-version storage and restoration together without disturbing unrelated changes. Reverted all four optimizations only in the allowed files, preserving independent later work. Checks passed 66 tests; the sole failure is the unchanged lazy-header test, which must fail after the requested rollback, so fixing it would contradict..."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2517 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-22 07:14.

**Where it is**

Internal name: c-81778e138f.

Repository: Akashog123/fastify. Change: 81778e138f.

Checks use base: ae312eea4e.

Final commit: 168ff1c91b.

Branch: ripcord/undo-81778e138f.

Trace id: trace_ac40902c-b5ce-45eb-b275-31831bb9f7d9.

**The change**

Written by Gürgün Dayıoğlu, on main since 2026-12-15 20:07; not released yet.

Not recorded: recheck duration, inspector text.

Pull request #4

</details>

</details>



## How to check this report

1. npx ripcord show 6845

2. git diff ae312eea4e7132ca9fe551a36a0b0f4a11991411 c059a472d77e15719edf0c295713257c6aa0a49f

3. Log: runs/night-shift.log (shift small). Open the shift journal and the trace named on the card.

4. <code>npx ripcord undo 6845</code> This checks everything again and asks before it merges.

External effects, data migrations and published events are outside these checks. Installed package changes are not attempted; this report checks no file existence and merges nothing.

Versions: Ripcord 0.1.0 (671bde7acac9a9d4f43092f78d9433c5dfffeaf3).

Started 2026-12-22 07:06.

This night is still open.

Report written at: 2026-12-22T07:40:45+05:30.

Spend note: Estimated from stored settlements and open reservations, not a bill; unrecorded usage is unknown.

<details><summary>Full commit ids</summary>

| Change | Commit |
| --- | --- |
| Base | ae312eea4e7132ca9fe551a36a0b0f4a11991411 |
| #6845 fix: clear trailer state when removing all trailers: original | 7299a57d3fdce7da49f2c6d19ba08dc673e53f22 |
| #6845 fix: clear trailer state when removing all trailers: final | c059a472d77e15719edf0c295713257c6aa0a49f |
| #7381 fix(404): route unknown HTTP/2 methods to the not-found handler: original | af612e69ae7fcd8bdc797e53922dc11f9066e663 |
| #7381 fix(404): route unknown HTTP/2 methods to the not-found handler: final | d1434c0d7f298846b296070e73bca6b36bc9221a |
| #7380 perf: do not read req.headers in the route handler: original | 81778e138fe564e8e847162614e443a65f5bffa2 |
| #7380 perf: do not read req.headers in the route handler: final | 168ff1c91bbf5a078188d4e5e443adc32bea7efa |

</details>

Links are left out where their recorded destination is not allowed.
