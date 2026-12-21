# 00 Scaffold

Set up the toolchain only. Write no product code.

1. `tsconfig.json`: strict, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
   `noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride`. Module and resolution `NodeNext`, target
   `ES2024`, `noEmit`, types `node`. Include `src`, `tests` and the config files.
2. `eslint.config.js` (flat config): `@eslint/js` is not installed, so build on `typescript-eslint`
   (`strictTypeChecked`) and `eslint-plugin-sonarjs` (recommended). Set cognitive complexity to 15 as an
   error. Ignore `node_modules`, `dist`, `coverage`, `target-workspace`, `.nightwatch`, `runs`.
3. `vitest.config.ts`: node environment, tests in `tests/**/*.test.ts`, v8 coverage over `src/**/*.ts` with
   `text-summary` and `lcov` reporters, `testTimeout` 20 seconds.
4. `package.json` scripts: `typecheck`, `lint` (`eslint . --max-warnings 0`), `test` (`vitest run`),
   `test:coverage`, and `nightwatch` (`node --import tsx src/index.ts`). Keep every existing field and
   every pinned version.
5. One tiny module, `src/version.ts`, that exports the version read from `package.json`, and a test for it,
   so that all three checks have something real to run on.

Finish by running all three checks and reporting their output honestly.
