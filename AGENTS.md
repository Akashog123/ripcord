# NightWatch: rules for coding agents

NightWatch is an unattended overnight crew. Omega agents choose SonarQube findings, prove each one with
a failing test, hand the fix to headless Tirion, and keep only fixes that pass every gate.
`nightwatch_master_blueprint.md` is the original brief. Files in `specs/` are newer and win over it.

## Checks
- Run `npm run typecheck`, `npm run lint` and `npm test` before you finish. All three must pass.
- Never weaken, skip or delete a test, a lint rule or a compiler option to make a check pass.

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

## Omega
- Read the installed declarations in `node_modules/@future-agi/*/dist/*.d.ts` before you call an API.
  `.nightwatch/VERIFIED_APIS.md` lists the signatures that were already checked. Newer docs on the web
  describe a newer version than the one installed.

## Git
- Do not commit, push, or change branches. The person or script that started you does that.
