# How Tirion built Ripcord

[`sessions.tsv`](sessions.tsv) lists every headless run of Tirion that worked on Ripcord's own code, failed ones included: when it ended, which task it had, the session, the tool calls, how many of them were refused, and the result. It was written from the records Tirion prints at the end of a run (`--json`). Task texts and answers are not part of it.

- A task that failed the type check, the lint or a test got the output back in the same session. Those are the runs `-r2`, `-r3` and so on.
- `permission_fail` in the first hours means that Tirion asked for a permission, nobody was there to give it, and the run ended. Later a hook answered such calls with a reason, and Tirion went on. Those calls stand in the column `refused`.
- The commits that contain this work say `Built with Tirion 0.3.0`: `git log --grep="Built with Tirion"`.
- The sessions of the nights are not in this list. They stand in the logs in [`runs/`](../../runs).
