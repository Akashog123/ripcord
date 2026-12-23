# How Tirion built Ripcord

[`sessions.tsv`](sessions.tsv) lists the headless runs of Tirion that worked on Ripcord's own code, failed ones included. Some runs are missing: a run that was cut off left no record, and a run that was started again under the same name replaced the record of the first one. So the real numbers are a little higher. Gaps in the turn numbers of a session show where that may be the case. The list says when a run ended, which task it had, the session, the tool calls, how many of them were refused, and the result. It was written from the records Tirion prints at the end of a run (`--json`). Task texts and answers are not part of it.

- A task that failed the type check, the lint or a test got the output back in the same session. Those are the runs `-r2`, `-r3` and so on.
- `permission_fail` (14 runs, the last on 22 December at 14:06) means that Tirion asked for a permission, nobody was there to give it, and the run ended. A hook answers such calls with a reason instead, so that Tirion can go on. Those calls stand in the column `refused`.
- `failure` (5 runs): four times the model service was overloaded, once an answer became too long. `incomplete` (2 runs): Tirion stopped before the task was done. The next run went on from there.
- The commits that contain this work say `Built with Tirion 0.3.0`: `git log --grep="Built with Tirion"`.
- The sessions of the nights are not in this list. Those that wrote the rollbacks stand in the logs in [`runs/`](../../runs).
