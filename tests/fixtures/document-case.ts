import type { Repo } from './repo.js';

const padding = Array.from({ length: 8 }, (_, index) => `export const pad${String(index)} = 0;\n`).join('');
export function errorSource(own: boolean, later: boolean): string {
  return `const own = ${String(own)};\n${padding}const later = ${String(later)};\n`
    + "export const errors = [...Array.from({ length: 95 }, (_, index) => `ERR_${index}`), ...(own ? ['ERR_OWN'] : []), ...(later ? ['ERR_LATER'] : [])];\n";
}
export function errorDocument(own: boolean, later: boolean): string {
  const lines = Array.from({ length: 95 }, (_, index) => `ERR_${String(index)}`);
  if (own) lines.splice(45, 0, 'ERR_OWN');
  if (later) lines.push('ERR_LATER');
  return lines.join('\n') + '\n';
}
export function errorTests(count: number, own: boolean): string {
  return `const expectedErrors = ${String(count)};\n`
    + "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n"
    + "import { readFileSync } from 'node:fs';\nimport { errors } from '../src/a.mjs';\n\n"
    + 'test(`should expose ${expectedErrors} errors`, () => {\n  assert.equal(errors.length, expectedErrors);\n});\n\n'
    + "test('documents only existing errors', () => {\n  const documented = readFileSync(new URL('../docs/Errors.md', import.meta.url), 'utf8').trim().split('\\n');\n  assert.deepEqual(documented.sort(), [...errors].sort());\n});\n\n"
    + (own ? "test('own error', () => {\n  assert.ok(errors.includes('ERR_OWN'));\n});\n" : '');
}
export async function documentCase(repo: Repo, later = true) {
  await repo.commit('older errors', { 'src/a.mjs': errorSource(false, false), 'test/a.mjs': errorTests(95, false),
    'docs/Errors.md': errorDocument(false, false), 'CHANGELOG.md': 'Older release\n' });
  const commit = await repo.commit('Add an error (#7299)', { 'src/a.mjs': errorSource(true, false),
    'test/a.mjs': errorTests(96, true), 'docs/Errors.md': errorDocument(true, false), 'CHANGELOG.md': 'Own release\n' });
  const change = await repo.change(commit);
  const base = later ? await repo.commit('Add a later error', { 'src/a.mjs': errorSource(true, true),
    'test/a.mjs': errorTests(97, true), 'docs/Errors.md': errorDocument(true, true) }) : commit;
  return { change, base };
}
