# 00 Ripcord: the design

Four rules hold everywhere: Omega runs the crew, Tirion writes the code, SonarQube decides, state survives `kill -9`.

## What it does

Every night Ripcord takes the changes that were merged recently and tries to undo each one on today's main
branch. In the morning there is a tested rollback waiting for each change, or a clear reason why there is none.
Nothing is merged at night. A person pulls the cord: `ripcord undo <change>`.

It is for the moment when redeploying the last build is not enough, because that build also carries changes you must
keep.

## When is a rollback ready?

Code decides. Every line below is a check with stored evidence, and all of them must hold for one commit:
1. **Written by Tirion** on today's main, only in the source files the change touched or that are in conflict,
   following later renames to today's paths for both source and tests.
2. **No trace:** `git blame` finds no line of the undone change left in those files. Lines of later changes that the
   rollback removed are counted by change and shown on the card.
3. **The witness:** today's own tests notice. At least one test fails on the rolled-back source that passes again once
   the change's own test edits are taken back too.
4. **No damage:** with those test edits taken back, the full suite and lint give the same result as the base commit.
   Tests that already fail on the base commit are listed, never hidden.
5. **Not refuted:** an independent Omega agent looked for a concrete loss and found none. It can only reject.
6. **SonarQube** analysed the pull request at exactly this commit, and its quality gate is OK.
7. **No known flaw comes back:** the change is not the fix of a published security advisory. Read the target's
   published advisories, compare them with the changes using the advisory reader and checker, and prove each match
   against a changed source line. Also treat a direct, non-merge commit within 14 days before publication as a likely
   fix when at least half the listed changes have pull request numbers. Keep message and added-code evidence too.
   An unreadable advisory list stops the survey; an advisory the crew could not compare is named in the report.

This is evidence from the repository's own checks. It is not a promise that production is safe, and no text may
say so. Never write "proven", "guaranteed" or "safe".

## The control group

Git can undo many changes by itself. Tirion writes those too, and is never told Git's answer. The two results are
then compared line by line. This costs one short run per change and answers the question every team will ask: how
often is the coding agent right when we know the right answer? The morning report opens with that number, next to
the rollbacks Git could not do. A control rollback that differs from Git's still has to pass every check, and its
card shows the difference.

SonarQube gets a control too. Once a night Ripcord opens one pull request with a known bug in it, titled
`Canary: SonarQube must reject this`. When its gate is not `ERROR`, nothing that night may be `ready`. The canary
is closed again after the check.

## Outcomes, one per change

| Outcome | On the card | Decided by code when |
| --- | --- | --- |
| `ready` | Tested rollback | all seven checks hold |
| `unwitnessed` | Rollback, but no test shows a difference | equal to Git's exact reverse patch, checks 4 to 7 hold, no test notices |
| `tangled` | Undo these first | the last attempt is red only in tests that later changes wrote; they are named |
| `brings_back` | Do not undo: a known flaw comes back; for `crew`, this change fixed a published flaw; for `date`, this looks like a security fix | message or code evidence, a proved crew match to a published advisory, the direct-commit date rule, or a SonarQube bug or vulnerability in the last attempt; the pull request stays a draft |
| `gave_up` | We could not do it | attempts ran out for any other reason; the last reason is kept |
| `not_checked` | Not checked | the night ended, a service was down, a step crashed five times, preparation was refused for a change without a known flaw, or the undo changes packages |

Every change that was in scope gets exactly one outcome. The report also says how many changes were left out, and why.

## The night

1. **Survey** (code): fetch, pin the base commit, list the recent changes (spec 03) and read published advisories
   from `advisoriesFrom` (default `repo`). Measure the baseline. Before probes, compare advisories in their own
   durable item, with a separate epoch per GHSA id and only open, pending changes. Do the same for changes found later in the night.
   A bad advisory is named as unchecked and never stops the night. Use one in-memory comparison clock per item for both limits:
   30 minutes since its first unavailable advisory after the last answer, and 90 minutes of total comparing in this process.
   Any answer, including a permanent refusal, ends the outage and cancels the last-pass flag. Decide the last outage pass at its start,
   allowing a pause and another pass. A new process starts without an outage. Stop a pass after two consecutive outages.
   Count at most 5 minutes per question (the agent is bounded to 4 minutes), even if the computer sleeps, and at most the longest survey
   retry pause between passes. Count nothing else, including other work or gaps around a thrown pass. Keep finished refusals' reasons; only open advisories get the time-limit reason.
   Budget exhaustion and abort still stop work. Save proved quotes and reasons;
   close the item, record the whole fetched id union and update change evidence atomically. New advisories not compared with
   older changes are named as unchecked too. Open the canary.
2. **Probe** (code, every change): let Git try, and say clean, conflict or gone. This takes under a second for each
   change, so every change has a first fact within minutes.
3. **Rank** (Omega crew): order the changes with those facts. Newest first when the model is down. Code mixes in one
   control change after every two hard ones, so that both numbers exist early.
4. **Undo** (Omega task tree, one per change): `write-<n>`, then `prove-<n>`, at most `MAX_ATTEMPTS_PER_CHANGE` times.
5. **Watch:** when the queue is empty and time is left, fetch again every `POLL_COOLDOWN_SECONDS` and take newly
   merged changes. Idle time is logged as idle.
6. **Report** at the end, and after every closed change, so that a killed night still has one.

A shift lasts until its planned end, also when nothing is left to do. A service that is away at the start is tried again;
it never ends the night. Ctrl+C and `kill -9` only stop the program: the same command goes on with the same shift.
A pull request whose change did not end `ready` is closed with the reason, or stays a draft when it brings back a flaw or no
test would notice it.

## One change, step by step

A change is named by its commit, because many have no pull request number: name `c-<first 10 digits>`, item key
`<shift id>/<name>`, branch `ripcord/undo-<first 10 digits>`. A pull request number is an alias. Logs and cards show
`#7381` when there is one.

All steps run as Omega durable epochs through `runSteps` (spec 02). Every result that later steps build on is a commit
in the hub, kept under `refs/ripcord/...`; a step result holds its id. Each check opens a new folder from such a commit.

**`probe`**
1. `revert`: Git's own undo in a new folder. Clean: save the commit `git-undo`, with the test files undone as well.
   Conflict: save the list of files.
2. `witness` (only when clean, and only when the change is taken up): runs A and B (spec 03) on `git-undo`.

**`write-<n>`** (`solve` of the task tree)
1. `plan`: the Planner's brief. Later attempts get the evidence of the last failure and matching lessons.
2. `rewrite`: a new folder at the base commit. For a conflict, run `git revert --no-commit` in it, so that Tirion sees
   both sides, and put today's test files back. Run Tirion. Check the changed files and the conflict markers. Save the
   commit `candidate-<n>`.
3. `tests`: take the change's test edits back. A test file that nobody touched since the change goes back to its old
   version. The others are edited by Tirion, and code checks the result (spec 03). Save the commit `final-<n>`, with the
   trailers `Ripcord-Change`, `Ripcord-Attempt`, `Ripcord-Base` and `Tirion-Session`.

**`prove-<n>`** (`certify` of the task tree)
1. `trace`: check 2, on `final-<n>`.
2. `suite`: runs A and B, which give checks 3 and 4.
3. `inspect`: check 5.
4. `publish`: push `final-<n>` and open or update the one pull request on the fork. Replace an existing branch only
   when its head has the exact `Ripcord-Change: <change commit>` trailer and Ripcord's own committer; never overwrite a person's commit.
   Before pushing, check this branch's newest request in every state. A merge, or a person's closure during this night,
   stops the change as `not_checked`, without pushing or opening another request.
5. `sonar`: check 6. Store the gate, its conditions, the number of new lines it judged, and the new issues.

A failed check is a verdict: its evidence goes to the next attempt. A service that is down is not a verdict: the
item goes back to the queue and no attempt is spent.

A change with a known advisory runs through all of this as well, because in an emergency even a bad undo can be needed.
Its pull request is a draft, its card starts with the advisory, and it is never counted as ready.

## Who does what

Omega agents have read-only tools. Everything with an effect is a step run by code.
- **Dispatcher**: a crew of two tasks. The first groups the probed changes by risk, the second orders them. Input is
  a JSON array with title, files and probe facts. A guardrail sends missing or invented names back. On the last
  try code drops unknown names and adds missing ones, and logs it.
- **Planner** (`OMEGA_MODEL`): reads the change, the conflict and the later commits in the same lines, and writes the
  brief: what must go, what must stay, and the trap to avoid. The output has a schema.
- **Tirion**: writes the rollback in a locked-down folder (spec 04). It never commits.
- **Inspector** (`OMEGA_INSPECTOR_MODEL`): gets the diff, the change and the evidence, not Tirion's words. It is told
  that the return of the old behaviour is the goal. It answers one question: what is lost that this change did not add?
  Either `no_objection`, or an objection that names a file, a line and a failing case. An objection without all three
  is asked again once, then ignored and logged.
- **Scribe**: writes the headline of the report. Every number and name in it must match the ledger, else a plain
  template is used. The cards are always written by code.

Omega's trace file and the tree's events are kept for each item. A card shows the attempts, the verdict of each and
the trace id.

## Lessons

When an attempt fails and a later one succeeds, save one lesson: the files under today's names, what failed and what helped. The Planner
gets the lessons that share a file with its change. The card names the lessons that were used.

## The card

One per change, written by code from the ledger, the journal and Git. In this order:
1. Outcome, change, title, pull request link, who merged it when, and `first released in <tag>` or `not released yet`.
2. The advisory, when there is one.
3. **Comes back if you undo this:** the names of the tests that notice.
4. **Read these lines:** lines Tirion wrote that exist neither on main nor before the change. Usually none.
   Group them by file under `Read these lines in <file>, new in this rollback:`, as numbered code rows.
   Show at most 12 rows in total, then `and N more`.
5. **Also lost:** lines of later changes that the rollback removed, by change.
6. For a control change: identical to Git's reverse patch, or the difference.
7. SonarQube: the gate, how many new lines it judged, new issues.
8. Attempts: what was tried and why each one failed.
9. **Tested on** commit and time, and how long a new check takes.

## Commands

- `ripcord find <file>:<line>`: which change last wrote this line, and its card. During an incident people have a stack
  trace, not a pull request number.
- `ripcord show <change>`: the card.
- `ripcord undo <change>`: prints the card, then checks again: the pull request's head is the commit we verified,
  SonarQube says OK for it, and main is still the base commit. When main has moved, it builds the merge result in a new
  folder, measures today's main first (including its known red and unstable tests), then runs the suite on the merge
  against that baseline, allowing the card's own removed tests and stored accepted recounts.
  Failure to remove that folder is a separate warning, never a replacement for a failed check or a refusal by itself.
  Then a person types the name of the change (and the advisory, when there is one),
  and only then the pull request on the fork is merged. Any failed check stops it with the reason.
  If the report's stored facts show changed lines of a later security fix, print its card warning before confirmation and before any GitHub mutation.
  Refuse `--yes` with exit 3 and `This rollback changes lines of a security fix; run npx ripcord undo without --yes and type the change name in a terminal.`
  Without an `advisories-known` event, a ready card says `Published advisories: that night did not compare them with its changes`;
  refuse `--yes` and require the typed change name, while still listing advisories published since the shift start.

## Limits it states openly

- Data migrations, published events and other effects outside the repository cannot be undone by code.
- An undo that would change installed packages is not attempted, because the tests would run with the wrong ones.
- Rollbacks were checked against the base commit of the night.
- The target's own tests run on this computer, outside Tirion's sandbox, with a stripped environment and an empty
  home folder. Use Ripcord on repositories whose code you would run anyway.

## Modes

- **Live:** GitHub fork, SonarQube Cloud, Tirion and models as configured.
- **Drill:** `ripcord drill` builds a small repository with real merged changes and runs the same code with no keys
  and no network. Tirion, the models, GitHub and SonarQube are stand-ins there. Every line of its log and report
  says `DRILL`, and it cannot write to `runs/`. It exists so that anybody can pull the plug on it in a minute.

## Names

Product and package: `ripcord`. State folder: `.ripcord/`. Refs: `refs/ripcord/`.
