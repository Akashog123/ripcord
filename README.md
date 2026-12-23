# Ripcord

[![checks](https://github.com/Akashog123/ripcord/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Akashog123/ripcord/actions/workflows/ci.yml)
[![Quality gate](https://sonarqube.us/api/project_badges/measure?project=Akashog123_ripcord&metric=alert_status)](https://sonarqube.us/dashboard?id=Akashog123_ripcord)
[![MIT licence](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

**Every night, Ripcord rehearses undoing your recently merged changes. In the morning a tested rollback waits for each one, or a clear reason why there is none.**

[![The morning report after the night of 22 December: 67 tested rollbacks are ready, 26 of these Git could not do](docs/morning-report.png)](runs/MORNING_REPORT.md)

An incident at 3 a.m. often ends with "just revert it". Then Git answers with a conflict, or the revert goes through and takes someone's later fix with it. In [dotnet/runtime#126624](https://github.com/dotnet/runtime/issues/126624), [pulumi#8034](https://github.com/pulumi/pulumi/issues/8034) and [kueue#2246](https://github.com/kubernetes-sigs/kueue/pull/2246) GitHub's Revert button gave up the same way: the change could not be reverted automatically.

Ripcord finds that out the night before. It merges nothing. A person pulls the cord:

```
npx ripcord find lib/reply.js:183     which change wrote this line, and is there a rollback for it?
npx ripcord undo 7243                 checks the pull request, the gate and today's main again, asks you, then merges
```

Both run in the Ripcord folder, after a night.

## Last night on Fastify

One unattended shift on [our fork of Fastify](https://github.com/Akashog123/fastify): 7 hours, from 22 December 2026, 20:24 to 23 December, 03:24 (IST). Read the [morning report](runs/MORNING_REPORT.md), the [full log](runs/night-shift.log) and the [pull requests](https://github.com/Akashog123/fastify/pulls?q=is%3Apr+created%3A2026-12-22T14%3A50%3A00Z..2026-12-22T22%3A00%3A00Z) it opened. None was merged. We closed them the next morning to make room for a second run, and they stay there as evidence.

| | |
| --- | --- |
| Changes looked at, merged in the last 365 days | 125 |
| Left out by rule, for example no source file, no test, or a release | 336 |
| Rollbacks the report calls ready | 67 |
| of these, Git alone ends in a conflict | 26 |
| Do not undo: a known flaw would come back | 12 |
| Another change has to be undone first | 4 |
| No test would notice the undo | 9 |
| Given up, with the reason | 28 |
| Not checked | 5 |
| Attempts our checks sent back | 79 |
| Restarts | 0 |
| Estimated model cost | $34.35, with one call of unknown cost counted at its highest possible price |

**Six of the 67 were wrong.** We checked them the next morning. More on that [below](#what-the-first-night-got-wrong).

**Tirion against Git.** Git could undo 58 of the changes by itself. Tirion wrote those too, without being told Git's answer, and 47 came out identical. Of the other 11, eight were called ready: six differ only in form, one is better than Git's ([below](#a-clean-revert-is-not-enough-either)), and one ([pull request 106](https://github.com/Akashog123/fastify/pull/106)) is among the six wrong ones. One needs another undo first, and two were given up.

## Green is not enough

Fastify once fixed a way to fill the server's memory: send a request body one byte per chunk. Ripcord rehearsed undoing that fix. 2,517 tests passed, the inspector had no objection, and SonarQube's gate was green. The report still says **Do not undo: a known flaw comes back**, and the [pull request](https://github.com/Akashog123/fastify/pull/35) stayed a draft, because the change belongs to a security advisory. A green pipeline alone would have offered it to you at 3 a.m.

## What the first night got wrong

Ripcord knew a security fix by its commit: an advisory number in the message or the code, or a merge from a private fork. In the morning we compared Fastify's published advisories with the night's changes, all 19 from the period these changes come from. Six of the 67 rollbacks marked ready would have brought back a published flaw that Fastify had already closed. None of those commits names an advisory:

| Change | Advisory | First night |
| --- | --- | --- |
| [#7343](https://github.com/Akashog123/fastify/pull/40) | [GHSA-7qrp-hgc9-5878](https://github.com/fastify/fastify/security/advisories/GHSA-7qrp-hgc9-5878) | ready |
| [#7183](https://github.com/Akashog123/fastify/pull/75) | [GHSA-5qj4-j8jg-phhx](https://github.com/fastify/fastify/security/advisories/GHSA-5qj4-j8jg-phhx) | ready |
| [`0c170ca13f`](https://github.com/Akashog123/fastify/pull/50) | [GHSA-hwr6-493r-vm6h](https://github.com/fastify/fastify/security/advisories/GHSA-hwr6-493r-vm6h) | ready |
| [`d66ebd121c`](https://github.com/Akashog123/fastify/pull/106) | [GHSA-p68q-wchp-6fh7](https://github.com/fastify/fastify/security/advisories/GHSA-p68q-wchp-6fh7) | ready |
| [`9493c0fb71`](https://github.com/Akashog123/fastify/pull/52) | [GHSA-w2qp-rph6-63g4](https://github.com/fastify/fastify/security/advisories/GHSA-w2qp-rph6-63g4) | ready |
| [`af079bd4c6`](https://github.com/Akashog123/fastify/pull/53) | [GHSA-3m5p-2c4r-xxw2](https://github.com/fastify/fastify/security/advisories/GHSA-3m5p-2c4r-xxw2) | ready |

A seventh fix, `3aa8dfd729` for [GHSA-9q9j-q6p8-xq58](https://github.com/fastify/fastify/security/advisories/GHSA-9q9j-q6p8-xq58), was not offered as ready, but its card did not warn about the flaw either.

The log and the report of that night stay as they were written. The six pull requests also carry a note that says why nobody should merge them. Ripcord got an advisory reader: an Omega agent compares the advisories of that period with the merged changes, a second agent has to quote the changed line that closes the flaw, and code checks that quote against the diff. A commit without a pull request that landed up to 14 days before an advisory is marked by its date as well. An advisory that cannot be compared is named in the report. `ripcord undo` reads the list again before it merges, because an advisory can be published after the night.

A second run with this reader is under way. Its log and report will be added here.

## Where Git stops

[#7049](https://github.com/Akashog123/fastify/pull/43) changed how Fastify reads a request body. Later, the fix for the flaw [above](#green-is-not-enough) rewrote the same lines, so Git's undo ends in a conflict. Taking the old file back looks like the way out, and it brings the flaw back: the fix's own test then finds 21 MB of memory held for 0.66 MB of data. Our checks sent Tirion's first two attempts back, because lines of the old change were left. The third is complete: it brings back the old way of reading, carries the protection over into it, and the same test passes. You can repeat it with the commands in [`docs/evidence/7049`](docs/evidence/7049).

A person should still look there first: the first night's card only says "Also lost: 19 lines" of that fix. So the card and `ripcord undo` now start with the security fix whose lines a rollback changes, and `undo` then wants a typed answer.

## A clean revert is not enough either

Git undoes Fastify's [#7155 rollback](https://github.com/Akashog123/fastify/pull/73) without a conflict, and with Git's version no other test changes its result. But a later fix still reads the flag that this undo removes. Routes under a prefix then report `HEAD /v1` twice to the `onRoute` hook, and `HEAD /v1/` never. Ripcord's rollback changes that later line with it, and the hook reports what it reports today. You can check it yourself with [`docs/evidence/7155`](docs/evidence/7155).

## Try it without a key

```
git clone https://github.com/Akashog123/ripcord && cd ripcord
npm ci
npm run drill
```

**Now pull the plug.** Kill the drill at any moment, with Ctrl+C or with the kill command it prints, and run `npm run drill` again. It goes on at the step where it stopped, and says how many finished steps it did not run again. A whole drill takes about three minutes. On Windows, some `ERROR` lines from `taskkill` are normal. The drill uses the real code with stand-ins for Tirion, the models, GitHub and SonarQube, and marks every line with `DRILL`.

We did the same to a one-hour rehearsal on Fastify, the afternoon before the night, with two rollbacks in progress: Tirion was writing one, and Ripcord was taking back the test edits of the other. At 16:43:51 a script killed all 14 processes, and a minute later the same command started again. From the [log](docs/rehearsal/night-shift.log):

```
2026-12-22T16:43:23+05:30 TIRION   #7388 attempt 1: writes the rollback.
2026-12-22T16:45:30+05:30 RESUME   Shift 8219cbcc-0d6b-44be-b53f-0da4cb775da3: settled 2 interrupted reservations at their full amount, $3.00.
2026-12-22T16:45:30+05:30 RESUME   RESUMING INTERRUPTED SHIFT 8219cbcc-0d6b-44be-b53f-0da4cb775da3
2026-12-22T16:45:30+05:30 RESUME   #7388 continues at step 2 of 3 (rewrite) of write-1, 1 finished step will not run again
2026-12-22T16:45:30+05:30 RESUME   #7367 continues at step 3 of 3 (tests) of write-1, 2 finished steps will not run again
```

157 steps were finished at the kill, and none of them ran again. You can count that yourself in [`docs/rehearsal`](docs/rehearsal), which lists every step with its time and has the output of the kill.

Both had their answer 11 minutes after the restart: #7388 became a tested rollback, and #7367 turned out to need #7388 undone first.

State lives in two places: finished steps in Omega's SQLite journal, code in Git commits under `refs/ripcord/`. A finished step is replayed and never run again. A step that was cut off first looks for its own result, so there is never a second pull request.

## The crew

![One change goes through the night: advisory reader, dispatcher, planner, Tirion, checks, inspector, SonarQube, and a person at the end](docs/crew.svg)

| Who | Does what | Built on |
| --- | --- | --- |
| Dispatcher | orders the night: what is most likely to be needed first | Omega `defineCrew` |
| Advisory reader | finds the changes that closed a published security flaw, and has to quote the line | two Omega agents, checked by code |
| Planner | says what must go and what later work must stay | Omega agent, read-only tools |
| **Tirion** | writes every rollback, in a folder where it may touch only the listed files | Tirion headless, one process per attempt, a hook on every tool call |
| Checks | trace, tests and lint, in code | `git blame`, the target's own suite |
| Inspector | another model looks for something that was lost, with a file, a line and a failing case | Omega agent, read-only tools |
| **SonarQube Cloud** | judges the pull request at exactly this commit | quality gate; `NONE` is not a pass |
| You | decide | `npx ripcord undo` |

Where Git ends in a conflict, Tirion starts from Git's unfinished undo and settles it. When a check fails, its evidence goes back to the planner and Tirion tries again, at most three times. A failure that comes twice in the same way ends the change with a reason. What helped is kept in Omega's memory for the next change.

## When is a rollback ready?

Code decides and stores the evidence. All seven must hold for one commit:

1. Tirion wrote it on today's main, only in files the change touched.
2. `git blame` finds no line of the undone change.
3. Today's own tests notice the undo. If nothing notices, the report says so.
4. With the change's own test edits taken back, the full suite gives the same result as main.
5. The inspector has no objection that it can prove.
6. SonarQube analysed exactly this commit, and the quality gate is OK.
7. The change is not the fix of a published security advisory.

**Two controls keep it honest.** Git can undo many changes by itself. Tirion writes those too, is never told Git's answer, and the report opens with how often the two match. And once a night Ripcord opens a pull request with a planted bug: if SonarQube does not reject it, no rollback of that night counts as ready.

This is evidence from your own checks. It is not a promise about production.

## Where to look

| Question | Answer |
| --- | --- |
| Did it run alone for six hours? | [`runs/night-shift.log`](runs/night-shift.log), one line per event, a heartbeat every five minutes |
| What did it cost, what went wrong? | [`runs/MORNING_REPORT.md`](runs/MORNING_REPORT.md), section "3:40 AM confessions" |
| Does it survive `kill -9`? | `npm run drill`, and [`tests/`](tests) kill it at 60 points of a change with three attempts |
| Can it merge by itself? | No. The only merge of a rollback is in [`src/cli/undo.ts`](src/cli/undo.ts), and the night never calls it |
| Can Tirion change other files? | The hook in [`src/tirion/`](src/tirion) refuses them, and code checks the result again |
| Is the gate real? | [This repository](https://sonarqube.us/dashboard?id=Akashog123_ripcord) on SonarQube Cloud, and the [planted bug](https://sonarqube.us/dashboard?id=Akashog123_fastify&pullRequest=28) it rejected after 33 seconds. Of the 95 rollbacks it judged that night, it rejected none |

## Run it on your repository

You need Node 22.18 or later, Git, the GitHub CLI signed in, [Tirion](https://www.tirioncode.com/docs/quickstart/) and a model key.

1. Import the repository in SonarQube Cloud and leave Automatic Analysis on.
2. Describe it in [`ripcord.target.json`](ripcord.target.json): folders, how one test file is run, checks, SonarQube project.
3. Copy [`.env.example`](.env.example) to `.env` and set the models, a key and a spending limit.
4. `npm run doctor` checks every one of these and says what is missing.
5. `npm run shift:start`. In the morning: `npm run shift:report`.

The target's test files must run with `node --test`.

## What it does not do

- It cannot undo data migrations, published events or anything else outside the repository.
- It does not try an undo that changes installed packages.
- It leaves out releases, chores and earlier reverts by their title. One of these chores, #6414, closed a published flaw in Fastify ([GHSA-jx2c-rxcm-jvmq](https://github.com/fastify/fastify/security/advisories/GHSA-jx2c-rxcm-jvmq)), so read a chore before you revert it by hand.
- It checks against the main branch of that night. `ripcord undo` runs the suite again when main has moved.
- The target's tests run on your computer. Use it on repositories whose code you would run anyway.

## How it was built

Tirion wrote nearly all of the product code, milestone by milestone; every commit with its code names its version. SonarQube Cloud checks every pull request of this repository, and Tirion fixes what it finds. Two findings changed the design:

- **Path traversal in the guard** (S8707). The hook that keeps Tirion inside its folder read its own rules from a path on the command line. It now reads them from the folder it lies in ([d8863f0](https://github.com/Akashog123/ripcord/commit/d8863f0)).
- **An error that could vanish** (S1143). Closing a folder threw from a `finally` block and could hide the real cause ([acdbe21](https://github.com/Akashog123/ripcord/commit/acdbe21)).

Other AI tools: Claude Code planned, wrote the specs in [`specs/`](specs), joined the branches, made small fixes by hand and reviewed every change. Codex did a second, independent review. During the night, Tirion and the inspector ran on `gpt-6.1-sol`, and the other agents on `gpt-6.1-terra`.

The installed APIs of Omega and Tirion were checked one by one before use: [`docs/VERIFIED_APIS.md`](docs/VERIFIED_APIS.md).

MIT licence.
