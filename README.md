# Ripcord

[![checks](https://github.com/Akashog123/ripcord/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Akashog123/ripcord/actions/workflows/ci.yml)
[![Quality gate](https://sonarqube.us/api/project_badges/measure?project=Akashog123_ripcord&metric=alert_status)](https://sonarqube.us/dashboard?id=Akashog123_ripcord)
[![MIT licence](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

**Every night, Ripcord rehearses undoing your recently merged changes. In the morning a tested rollback waits for each one, or a clear reason why there is none.**

**[Watch the demo (2:50)](https://youtu.be/wfvYq7Cc8wM)**

[![The morning report after the night of 22 December: 67 tested rollbacks are ready, 26 of these Git could not do](docs/morning-report.png)](runs/MORNING_REPORT.md)

The report as the first night wrote it. Six of these 67 were wrong, and [that changed the crew](#what-the-first-night-got-wrong). In the second run, the other 61 were ready again and the six were refused.

An incident at 3 a.m. often ends with "just revert it". Then Git answers with a conflict, or the revert goes through and takes someone's later fix with it. In [dotnet/runtime#126624](https://github.com/dotnet/runtime/issues/126624), [pulumi#8034](https://github.com/pulumi/pulumi/issues/8034) and [kueue#2246](https://github.com/kubernetes-sigs/kueue/pull/2246) GitHub's Revert button gave up the same way: the change could not be reverted automatically.

Ripcord finds that out the night before. It merges nothing. A person pulls the cord:

```bash
npx ripcord find lib/context.js:91   # who wrote this line, can it be undone?
npx ripcord undo 7356                # checks the pull request, the gate and main again, asks you, then merges
```

Both run in the Ripcord folder, after a night. (The npm package called `ripcord` is a different project.)

For that change, `git revert` stops with conflicts in two files. In one of the conflicts, five assignments have to go and one has to stay, because a later change added it. Ripcord's [rollback](https://github.com/Akashog123/fastify/pull/30) gets that right. It works today for repositories whose tests run with `node --test`.

## One system, three tools

![One change goes through the night: advisory reader, dispatcher, planner, Tirion, checks, inspector, SonarQube, and a person at the end](docs/crew.svg)

| | In the night | On Ripcord's own code | Open it |
| --- | --- | --- | --- |
| **Omega** | runs the crew of seven agents. `defineCrew` orders the night and reads the security advisories. `runVerifiedTaskTree` drives each change from writing to proof. The journal keeps every finished step, so a killed night goes on where it stopped | runs the same way in `npm run drill`, without a key | [`src/crew/`](src/crew), [`src/durable/`](src/durable) |
| **Tirion** | writes the source code of every rollback and is the only agent that may write code. A hook checks each of its tool calls before it runs | wrote nearly all of it: 49 sessions, and 34 commits that say `Built with Tirion` | [list of sessions](docs/build/sessions.tsv) |
| **SonarQube Cloud** | judges each pull request at exactly that commit, and has to reject one planted bug a night | found 14 problems so far. Tirion fixed all of them, and `main` passes the gate | [this repository](https://sonarqube.us/dashboard?id=Akashog123_ripcord), the [planted bug](https://sonarqube.us/dashboard?id=Akashog123_fastify&pullRequest=28) |

They work in a loop. When a check fails, its evidence goes back to the planner, and Tirion tries again, at most three times. In the first night 79 attempts failed a check. A red SonarQube gate goes back the same way. That night it did not have to: SonarQube rejected the planted bug and none of the 95 rollbacks it judged.

## The first night on Fastify

One unattended shift on [our fork of Fastify](https://github.com/Akashog123/fastify): 7 hours, from 22 December 2026, 20:24 to 23 December, 03:24 (IST). The second run started the next morning at 07:30, after we had fixed [what the first one got wrong](#what-the-first-night-got-wrong). Read the [morning report](runs/MORNING_REPORT.md), the [full log](runs/night-shift.log) and the [pull requests](https://github.com/Akashog123/fastify/pulls?q=is%3Apr+created%3A2026-12-22T14%3A50%3A00Z..2026-12-22T22%3A00%3A00Z) it opened. None was merged. We closed them the next morning to make room for a second run, and they stay there as evidence.

| | First night | Second run |
| --- | ---: | ---: |
| Changes in scope, merged in the last 365 days | 125 | 125 |
| Other commits, left out by rule: no source file, no test, a chore, release or revert by its title, a branch merge, or too old | 336 | 336 |
| Rollbacks the report calls ready | 67 | 61 |
| of these, Git alone ends in a conflict | 26 | 23 |
| Do not undo: a known flaw would come back | 12 | 19 |
| Another change has to be undone first | 4 | 4 |
| No test fails without the change, so nothing proves the undo | 9 | 8 |
| Given up, with the reason | 28 | 28 |
| Not checked | 5 | 5 |
| Attempts by Tirion that failed a check | 79 | 80 |
| Restarts | 0 | 0 |
| Estimated model cost | $34.35 | $32.05 |

Each report also names one run of an agent whose cost is not known.

**Six of the 67 were wrong.** We compared them with the published advisories the next morning. More on that [below](#what-the-first-night-got-wrong). The second run marks all six "do not undo", and the other 61 were ready again.

**Tirion against Git.** Git could undo 58 of the changes by itself. Tirion wrote those too, without being told Git's answer, and 47 came out identical. The other 11 differ. Eight of those were called ready: six differ from Git's only in form, one is [better than Git's](docs/evidence/7155), and [one](https://github.com/Akashog123/fastify/pull/106) is among the six wrong ones. The remaining three were not offered.

## Green is not enough

Fastify once fixed a way to fill the server's memory: send a request body one byte per chunk. Ripcord rehearsed undoing that fix. 2,517 tests passed, the inspector had no objection, and SonarQube's gate was green. The report still says **Do not undo: a known flaw comes back**, and the [pull request](https://github.com/Akashog123/fastify/pull/35) stayed a draft, because the change belongs to a security advisory. A green pipeline alone would have offered it to you at 3 a.m.

## What the first night got wrong

The first night recognised a security fix only by an advisory number in the commit or the code, or by a merge from a private security fork. In the morning we compared Fastify's published advisories with the night's changes, all 19 from the period these changes come from. Six of the 67 rollbacks marked ready would have brought back a published flaw that Fastify had already closed. None of those commits names an advisory:

| Change | Advisory | First night | Second run |
| --- | --- | --- | --- |
| [#7343](https://github.com/Akashog123/fastify/pull/40) | [GHSA-7qrp-hgc9-5878](https://github.com/fastify/fastify/security/advisories/GHSA-7qrp-hgc9-5878) | ready | do not undo |
| [#7183](https://github.com/Akashog123/fastify/pull/75) | [GHSA-5qj4-j8jg-phhx](https://github.com/fastify/fastify/security/advisories/GHSA-5qj4-j8jg-phhx) | ready | do not undo |
| [`0c170ca13f`](https://github.com/Akashog123/fastify/pull/50) | [GHSA-hwr6-493r-vm6h](https://github.com/fastify/fastify/security/advisories/GHSA-hwr6-493r-vm6h) | ready | do not undo |
| [`d66ebd121c`](https://github.com/Akashog123/fastify/pull/106) | [GHSA-p68q-wchp-6fh7](https://github.com/fastify/fastify/security/advisories/GHSA-p68q-wchp-6fh7) | ready | do not undo |
| [`9493c0fb71`](https://github.com/Akashog123/fastify/pull/52) | [GHSA-w2qp-rph6-63g4](https://github.com/fastify/fastify/security/advisories/GHSA-w2qp-rph6-63g4) | ready | do not undo |
| [`af079bd4c6`](https://github.com/Akashog123/fastify/pull/53) | [GHSA-3m5p-2c4r-xxw2](https://github.com/fastify/fastify/security/advisories/GHSA-3m5p-2c4r-xxw2) | ready | do not undo |

A seventh fix, `3aa8dfd729` for [GHSA-9q9j-q6p8-xq58](https://github.com/fastify/fastify/security/advisories/GHSA-9q9j-q6p8-xq58), was not offered as ready, but its card did not warn about the flaw either.

The log and the report of that night stay as they were written. The six pull requests also carry a note that says why nobody should merge them. Ripcord got an advisory reader: an Omega agent compares the advisories of that period with the merged changes, a second agent has to quote the changed line that closes the flaw, and code checks that quote against the diff. In a repository that normally uses pull requests, Ripcord also marks a commit as a possible security fix when it reached main without one, at most 14 days before an advisory came out. An advisory that cannot be compared is named in the report. `ripcord undo` reads the list again before it merges, because an advisory can be published after the night.

Then it ran again, from the start: 7 h 1 min, 61 rollbacks ready, 19 marked "do not undo". **They are the same 61 as in the first night. The only ones missing are the six wrong ones.** The reader found all seven fixes without being told about them. It also made three wrong links: two extra advisories for #7183 and one for `35c3237573`. Both changes are real security fixes, so no good rollback was refused because of it. The second run has its own [report](runs/second/MORNING_REPORT.md) and [log](runs/second/night-shift.log).

## Where Git stops

[#7049](https://github.com/Akashog123/fastify/pull/43) changed how Fastify reads a request body. Later, the fix for the flaw [above](#green-is-not-enough) rewrote the same lines, so Git's undo ends in a conflict. Taking the old file back looks like the way out, and it brings the flaw back: the fix's own test then finds 21 MB of memory held for 0.66 MB of data. Our checks sent Tirion's first two attempts back, because lines of the old change were left. The third is complete: it brings back the old way of reading, carries the protection over into it, and the same test passes. You can repeat it with the commands in [`docs/evidence/7049`](docs/evidence/7049).

A person should still read those lines. The first night's report only said "Also lost: 19 lines" and did not say that they belong to a security fix. Now the card and `ripcord undo` start with that security fix, and `undo` wants a typed answer.

## Try it without a key

You need Node 22.18 or later, Git and, on Linux, `ps`. No key and no account.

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

State lives in two places: finished steps in Omega's SQLite journal, code in Git commits under `refs/ripcord/`. A finished step is replayed and never run again. A step that was cut off starts again. It first checks whether its commit or pull request already exists, and then uses that one.

## The crew

| Who | Does what | Built on |
| --- | --- | --- |
| Dispatcher | two agents: the surveyor groups the changes, the ranker puts first what is most likely to be needed | Omega `defineCrew` |
| Advisory reader | two agents: one finds the changes that closed a published security flaw, the other has to quote the line | Omega `defineCrew`, checked by code |
| Planner | says what has to go and which later work has to stay | Omega agent, read-only tools |
| **Tirion** | writes the source code of every rollback, in a folder where it may touch only the listed files. Git takes back the tests and documents, and Tirion settles conflicts in the tests | Tirion headless: one process for the source code, a second one when tests conflict, a hook on every tool call |
| Checks | trace, tests and lint, in code | `git blame`, the target's own suite |
| Inspector | a second agent looks for something that was lost, with a file, a line and a failing case. It never sees what Tirion said about its work | Omega agent, read-only tools |
| **SonarQube Cloud** | judges the pull request at exactly this commit | quality gate; `NONE` is not a pass |
| Scribe | writes the headline of the morning report; code writes every number | Omega agent |
| You | decide | `npx ripcord undo` |

When `git revert` ends in a conflict, Tirion gets the files with the conflict markers in them and resolves them. If the same failure comes twice, Ripcord gives the change up and writes down why. What helped goes into Omega's memory store and reaches the planner of the next change in the same files.

## When is a rollback ready?

Code decides and stores the evidence. All seven must hold for one commit:

1. Tirion wrote its source code on today's main, only in files the change touched.
2. `git blame` finds no line of the undone change in the source files.
3. At least one of today's tests fails without the change. If none does, the change is listed under "No test would notice", never as ready.
4. With the change's own test edits taken back too, every other test gives the same result as on main.
5. The inspector has no objection that it can prove.
6. SonarQube analysed exactly this commit, and the quality gate is OK.
7. The change is not known as the fix of a published security advisory. If an advisory could not be compared, the report names it and `ripcord undo` asks about it.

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
| Is the gate real? | [This repository](https://sonarqube.us/dashboard?id=Akashog123_ripcord) on SonarQube Cloud, and the [planted bug](https://sonarqube.us/dashboard?id=Akashog123_fastify&pullRequest=28) it rejected after 33 seconds. |

## Run it on your repository

You need Node 22.18 or later, Git, the GitHub CLI signed in, [Tirion](https://www.tirioncode.com/docs/quickstart/) and a model key.

1. Import the repository in SonarQube Cloud and leave Automatic Analysis on.
2. Describe it in [`ripcord.target.json`](ripcord.target.json): folders, how one test file is run, checks, SonarQube project.
3. Copy [`.env.example`](.env.example) to `.env` and set the models, a key and a spending limit.
4. `npm run doctor` checks every one of these and says what is missing.
5. `npm run shift:start`. In the morning: `npm run shift:report`.

The target's test files must run with `node --test`. Fastify is the only repository it has worked on for a whole night so far.

## What it does not do

- It cannot undo data migrations, published events or anything else outside the repository.
- It does not try an undo that changes installed packages.
- It skips a commit that changes hundreds of files, because its file list is too long for one Git command on Windows. The report counts such commits.
- It skips a change whose title starts like a release, a chore or a revert, without looking at the code. One of these chores, #6414, closed a published flaw in Fastify ([GHSA-jx2c-rxcm-jvmq](https://github.com/fastify/fastify/security/advisories/GHSA-jx2c-rxcm-jvmq)), so read a chore before you revert it by hand.
- It checks against the main branch of that night. `ripcord undo` runs the suite again when main has moved.
- The target's tests run on your computer. Use it on repositories whose code you would run anyway.

## How it was built

Tirion wrote nearly all of the product code: at least 49 sessions with 6,991 tool calls, listed in [`docs/build`](docs/build). 34 commits say `Built with Tirion`. The few others are the design, setup, CI, time limits in tests and published texts. SonarQube Cloud checks every pull request of this repository and has found 14 problems so far. Tirion fixed them all. Two of them made Ripcord safer:

- **Path traversal in the guard** (S8707). The hook that keeps Tirion inside its folder read its own rules from a path on the command line. It now reads them from the folder it lies in ([d8863f0](https://github.com/Akashog123/ripcord/commit/d8863f0)).
- **Forgotten security facts** (S7737). In `undo`, the facts about later security fixes had an empty default, so a caller that left them out would have got no warning. They are required now ([59b6aa6](https://github.com/Akashog123/ripcord/commit/59b6aa6)).

Other AI tools: Claude Code planned, wrote the specs in [`specs/`](specs), joined the branches, made small fixes by hand and reviewed every change. Codex did a second, independent review. ElevenLabs made the video's narration, music and sound effects. Codex drew the video's characters, and code animates them around real recordings. During the night, Tirion and the inspector ran on `gpt-6.1-sol`, and the other agents on `gpt-6.1-terra`.

The installed APIs of Omega and Tirion were checked one by one before use: [`docs/VERIFIED_APIS.md`](docs/VERIFIED_APIS.md).

MIT licence.
