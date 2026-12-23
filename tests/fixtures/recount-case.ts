import { oldTest, source, type Repo } from './repo.js';
import { checkTests, planTests } from '../../src/rehearse/own-tests.js';

export const ownError = "test('own error', () => {\n  const error = new TypeError();\n  assert.ok(error instanceof TypeError);\n});\n\n";
export const laterError = "test('later error', () => {\n  assert.equal(2, 2);\n});\n";
export const computedError = 'test(`should expose ${expectedErrors} errors`, () => {\n  assert.equal(expectedErrors, expectedErrors);\n});\n\n';
export const errorFile = (count: number, own: boolean, later: boolean): string =>
  `const expectedErrors = ${String(count)};\n` + oldTest + '\n' + computedError + (own ? ownError : '') + (later ? laterError : '');

export async function errorCase(repo: Repo, next?: (text: string) => string) {
  await repo.commit('older error table', { 'test/a.mjs': errorFile(95, false, false) });
  const commit = await repo.commit('own error and count (#7299)', { 'src/a.mjs': source(2), 'test/a.mjs': errorFile(96, true, false) });
  const change = await repo.change(commit);
  const base = await repo.commit('later error and count (#7388)', { 'test/a.mjs': errorFile(97, true, true) });
  const plan = await planTests({ hub: repo.hub, base, change });
  const after = await repo.commit('resolve rollback', { 'test/a.mjs': next ? next(errorFile(96, false, true)) : errorFile(96, false, true) });
  return { base, change, after, plan, checked: await checkTests({ hub: repo.hub, base, after, change }) };
}

export async function sharedCase(repo: Repo, before: string, own: string, later: string, next: string) {
  const file = (line: string): string => oldTest + `test('counter', t => {\n  ${line}\n  assert.ok(true);\n});\n`;
  await repo.commit('older counter', { 'test/a.mjs': file(before) });
  const commit = await repo.commit('own counter', { 'src/a.mjs': source(2), 'test/a.mjs': file(own) });
  const change = await repo.change(commit);
  const base = await repo.commit('later counter', { 'test/a.mjs': file(later) });
  const after = await repo.commit('resolve counter', { 'test/a.mjs': file(next) });
  return checkTests({ hub: repo.hub, base, after, change });
}
