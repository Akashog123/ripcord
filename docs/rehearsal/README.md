# The rehearsal we killed

22 December 2026, one hour on [our fork of Fastify](https://github.com/Akashog123/fastify), three hours before the real night.

- [`night-shift.log`](night-shift.log): the log as Ripcord wrote it.
- [`steps.tsv`](steps.tsv): every start and every end of a step from the journal (`.ripcord/state.db`), in order, with `before` or `after` the kill.
- [`kill.txt`](kill.txt): what the kill script printed, and below it the lines that our start script writes when Ripcord ends or starts.

| | |
| --- | --- |
| 16:43:51.3 | A script ends the running process and everything below it with `taskkill /F /T`: 14 processes |
| 16:44:51.5 | The same command starts again |
| 16:45:30 | `RESUMING INTERRUPTED SHIFT` in the log |

The log has no line for the kill itself, because nothing was left to write one. It goes from 16:43:23 to 16:45:30. The times and the 14 processes are in `kill.txt`.

## Count it yourself

Steps finished before the kill, and how many of those appear again after it:

```
node -e "const r=require('fs').readFileSync('docs/rehearsal/steps.tsv','utf8').trim().split('\n').slice(1).map(l=>l.split('\t'));const k=x=>x.slice(2,5).join('/');const done=new Set(r.filter(x=>x[1]==='before'&&x[5]==='finished').map(k));console.log(done.size,r.filter(x=>x[1]==='after'&&done.has(k(x))).length)"
```

It prints `157 0`. Two steps were cut off: Tirion's rewrite for #7388, and the step that takes back the test edits of #7367 (`tests`). Both started again and finished.

The table has 266 starts: 258 steps finished, 5 ended with `failed` (twice the tests refused a rollback, and three times an inspector call went over its spending limit), 1 was `put off` because the model server was overloaded, and 2 were cut off by the kill.
