# Undoing Fastify #7155: Git's version and Ripcord's version

A small app with one route under a prefix prints what the `onRoute` hook reports.

| Version | What `onRoute` reports |
| --- | --- |
| today's main (`ae312eea4e`) | `GET /v1, HEAD /v1, HEAD /v1/` |
| Git's own undo of #7155 | `GET /v1, HEAD /v1, HEAD /v1` |
| Ripcord's rollback ([pull request 73](https://github.com/Akashog123/fastify/pull/73)) | `GET /v1, HEAD /v1, HEAD /v1/` |

#7155 added the flag `opts.isGeneratedHeadRoute`. A later fix, `7e0c8feb`, reads that flag. Git removes the line that sets it, finds no conflict, and leaves the later fix reading a flag that nobody sets. No other test notices: with both undos 2,518 tests pass, the change's own test notices, and none fails that passes today (two already fail on today's main on our machine, an IPv6 and an HTTP client test).

To repeat it, save this as `probe.cjs` outside the clone:

```js
// Usage: node probe.cjs <folder of a Fastify checkout, with its packages installed>
'use strict'
const path = require('node:path')

async function main () {
  const Fastify = require(path.join(path.resolve(process.argv[2] ?? '.'), 'fastify.js'))
  const app = Fastify({ exposeHeadRoutes: true })
  const reported = []
  app.addHook('onRoute', route => reported.push(`${route.method} ${route.url}`))
  app.register(async scope => { scope.get('/', async () => 'ok') }, { prefix: '/v1' })
  await app.ready()
  console.log(reported.join(', '))
  await app.close()
}

main().catch(error => { console.error(error); process.exitCode = 1 })
```

Then, in a clone of the fork with its packages installed:

```
git checkout main && node <path>/probe.cjs .
git revert --no-commit 6c14896e && git checkout HEAD -- docs test types && node <path>/probe.cjs .
git reset --hard && gh pr checkout 73 && node <path>/probe.cjs .
```
