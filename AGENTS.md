# Ripcord: rules for coding agents

Ripcord is an unattended overnight crew that prepares rollbacks of recently merged changes on today's main branch.
It verifies each rollback with a test witness, the target's checks, an independent inspector and SonarQube, and never merges it without a person.
`specs/00-ripcord.md` is the design. The other files in `specs/` describe one part each.

## Checks
- A harness runs `npm run typecheck`, `npm run lint` and `npm test` after you stop, and sends you the
  failures. All three must pass.
- Do not run npm, npx or vitest yourself: the Windows command sandbox blocks them and the run ends. You may
  run `node node_modules/typescript/bin/tsc --noEmit` and `node node_modules/eslint/bin/eslint.js .`.
- Never weaken, skip or delete a test, a lint rule or a compiler option to make a check pass.
- In your final answer, say what you changed and what you did not check.

## Code
- Node 22.18 or later, ESM, strict TypeScript. Relative imports end in `.js`.
- Runs on Windows, macOS and Linux. Build paths with `node:path`, and never assume `/tmp` or a POSIX shell.
- Start child processes with an argument array and `shell: false`. Give a child only the environment
  variables it needs.
- Cognitive complexity of 15 at most per function. Prefer small functions with one job.
- No unused code, no empty `catch`, no `any`, no non-null `!`. An error is handled, or it is passed on.
- Never print, log or commit a token. Everything a child process prints goes through the redactor.
- Report only what the code checked. "Not run" and "unknown" are valid results; a guess is not.
- Comments explain why, not what. Do not add comments that restate the code.
- Add no dependency. Ask in your final answer if one seems necessary.

- Never create a symlink or junction inside a git worktree. Removing the worktree can follow the link and
  delete the real folder.
- Text a person reads (logs, reports, README) is plain and confident, with no em dashes and no sales words.

## Omega
- Read the installed declarations in `node_modules/@future-agi/*/dist/*.d.ts` before you call an API.
  `docs/VERIFIED_APIS.md` lists the signatures that were already checked. Newer docs on the web
  describe a newer version than the one installed.

## Git
- Do not commit, push, or change branches. The person or script that started you does that.
