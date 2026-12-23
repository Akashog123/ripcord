# #7049: the rollback that keeps a later security fix

#7049 changed how Fastify reads a request body. Later, the fix for [GHSA-5jx6-q7gq-p2vm](https://github.com/fastify/fastify/security/advisories/GHSA-5jx6-q7gq-p2vm) rewrote the same lines: a client that sends a body one byte per chunk could fill the server's memory. Undoing #7049 with Git ends in a conflict in `lib/content-type-parser.js`.

Here you can compare the two ways out with the test that came with the security fix. You need Node 22 or later.

```
git clone https://github.com/Akashog123/fastify && cd fastify
npm install --ignore-scripts
git fetch origin pull/43/head
```

**Take the old file back:**

```
git checkout ae312eea4e
git checkout e6860c59fc~1 -- lib/content-type-parser.js
node --test test/content-parser-chunk-memory.test.js
```

`many tiny chunks do not amplify retained memory` fails: `retained 21230078 bytes for 655440 bytes of body data (amplification 32.4x)`. The exact number differs a little from run to run.

**Ripcord's rollback** ([pull request 43](https://github.com/Akashog123/fastify/pull/43)):

```
git reset --hard && git checkout 73e21e9cb3
node --test test/content-parser-chunk-memory.test.js
```

All three tests pass. The old decoding is back, and the protection moved into it.
