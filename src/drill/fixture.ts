import { mkdir, writeFile, rename, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createGit } from '../git/git.js';
import { createRedactor } from '../redact.js';
import { parseTarget } from '../target/target.js';
import type { Outcome } from '../report/types.js';

export interface Recording { number: number; commit: string; title: string; outcome: Outcome; files: Record<string, string>; first?: Record<string, string> }
export interface Fixture { base: string; recordings: Recording[] }
const rawPath = 'export const pathOf = value => value;';
const slashPath = "export const pathOf = value => value.replace(/\\/$/, '');";
const queryPath = "export const pathOf = value => value.split('?')[0].replace(/\\/$/, '');";
const spaced = (lines: string[]): string => lines.join('\n\n\n\n') + '\n';
const originals: Record<string, string> = {
  'src/router.mjs': spaced([rawPath, 'export const health = 404;', 'export const compression = false;', "export const route = path => ({ status: pathOf(path) === '/health' ? health : 404, compression });"]),
  'src/headers.mjs': spaced(["export const frame = 'ALLOW';", 'export const trace = false;', "export const server = 'router';"]),
  'src/auth.mjs': spaced(['export const escaped = false;', 'export const cookies = false;']),
  'src/limits.mjs': spaced(['export const bucket = 10;', 'export const finite = false;']),
  'src/cache.mjs': spaced(['export const maxAge = 10;']),
};
interface Edit { number: number; title: string; file: string; before: string; after: string; assertion: string; outcome: Outcome; extra?: [string, string] }
const edits: Edit[] = [
  { number: 101, title: 'Return a health response', file: 'router', before: 'health = 404', after: 'health = 200', assertion: 'assert.equal(m.health, 200)', outcome: 'ready' },
  { number: 102, title: 'Normalize trailing slashes', file: 'router', before: rawPath, after: slashPath, assertion: "assert.equal(m.pathOf('/users/'), '/users')", outcome: 'ready' },
  { number: 103, title: 'Deny framing and enable trace headers', file: 'headers', before: "frame = 'ALLOW'", after: "frame = 'DENY'", extra: ['trace = false', 'trace = true'], assertion: "assert.equal(m.frame, 'DENY'); assert.equal(m.trace, true)", outcome: 'ready' },
  { number: 104, title: 'Escape credentials, CVE-2026-12345', file: 'auth', before: 'escaped = false', after: 'escaped = true', assertion: 'assert.equal(m.escaped, true)', outcome: 'brings_back' },
  { number: 105, title: 'Increase request bucket capacity', file: 'limits', before: 'bucket = 10', after: 'bucket = 20', assertion: 'assert.equal(m.bucket, 20)', outcome: 'tangled' },
  { number: 106, title: 'Extend cache lifetime', file: 'cache', before: 'maxAge = 10', after: 'maxAge = 20', assertion: "assert.equal(typeof m.maxAge, 'number')", outcome: 'unwitnessed' },
  { number: 107, title: 'Bound numeric request limits', file: 'limits', before: 'finite = false', after: 'finite = true', assertion: 'assert.equal(m.finite, true)', outcome: 'brings_back' },
  { number: 108, title: 'Require secure cookie flags', file: 'auth', before: 'cookies = false', after: 'cookies = true', assertion: 'assert.equal(m.cookies, true)', outcome: 'gave_up' },
  { number: 109, title: 'Prepare compression dependency', file: 'router', before: 'compression = false', after: 'compression = true', assertion: 'assert.equal(m.compression, true)', outcome: 'not_checked' },
  { number: 110, title: 'Strip query strings and support larger batches', file: 'router', before: slashPath, after: queryPath, assertion: "assert.equal(m.pathOf('/users?sort=name'), '/users'); assert.equal(bucket, 20)", outcome: 'ready' },
];
export function drillTarget(root: string) {
  return parseTarget({ repo: 'drill/router', cloneUrl: join(root, 'remote.git'), source: ['src/**'], tests: ['test/**'], testFiles: ['test/*.mjs'],
    runTest: ['--test-reporter={reporter}', '--test-timeout=8000', '{file}'], sonarProject: 'drill', limit: 10 });
}
export async function atomicJson(path: string, value: unknown): Promise<void> {
  const temporary = path + '.tmp';
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
  await rename(temporary, path);
}
export async function readFixture(root: string): Promise<Fixture> {
  return JSON.parse(await readFile(join(root, 'fixture.json'), 'utf8')) as Fixture;
}
export async function buildFixture(root: string): Promise<Fixture> {
  const working = join(root, 'repository');
  await mkdir(join(working, 'src'), { recursive: true });
  await mkdir(join(working, 'test'), { recursive: true });
  const git = createGit({ gitDir: join(working, '.git'), workTree: working, redact: createRedactor([]) });
  await git.run(['init', '--initial-branch=main']);
  const contents: Record<string, string> = { ...originals, 'package.json': '{"type":"module"}\n' };
  for (const [file, text] of Object.entries(contents)) await writeFile(join(working, file), text);
  const commit = async (title: string): Promise<string> => {
    await git.run(['add', '--all']);
    await git.run(['-c', 'user.name=Drill', '-c', 'user.email=drill@localhost', 'commit', '--no-gpg-sign', '-m', title]);
    return (await git.run(['rev-parse', 'HEAD'])).trim();
  };
  await commit('DRILL initial router');
  const recordings: Recording[] = [];
  for (const edit of edits) {
    const file = `src/${edit.file}.mjs`;
    let text = contents[file] ?? '';
    text = text.replace(edit.before, edit.after);
    if (edit.extra) text = text.replace(...edit.extra);
    contents[file] = text;
    await writeFile(join(working, file), text);
    const imports = edit.number === 110 ? "import { bucket } from '../src/limits.mjs';\n" : '';
    await writeFile(join(working, `test/${String(edit.number)}.mjs`), `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport * as m from '../${file}';\n${imports}test('${edit.title}', () => { ${edit.assertion}; });\n`);
    if (edit.number === 109) await writeFile(join(working, 'package.json'), '{"type":"module","overrides":{"compression":"1.0.0"}}\n');
    const title = `${edit.title} (#${String(edit.number)})`;
    recordings.push({ number: edit.number, title, commit: await commit(title), outcome: edit.outcome, files: {} });
  }
  fillRecordings(recordings, contents);
  const base = (await git.run(['rev-parse', 'HEAD'])).trim();
  const remote = createGit({ gitDir: join(root, 'remote.git'), redact: createRedactor([]) });
  await remote.run(['init', '--bare', '--initial-branch=main']);
  await git.run(['remote', 'add', 'origin', join(root, 'remote.git')]);
  await git.run(['push', 'origin', 'main']);
  const fixture = { base, recordings };
  await atomicJson(join(root, 'fixture.json'), fixture);
  return fixture;
}
function fillRecordings(recordings: Recording[], contents: Record<string, string>): void {
  for (const [index, recording] of recordings.entries()) {
    const edit = edits[index];
    if (!edit) throw new Error('Missing DRILL recording');
    const file = `src/${edit.file}.mjs`;
    let text = (contents[file] ?? '').replace(edit.after, edit.before);
    if (edit.extra) text = text.replace(edit.extra[1], edit.extra[0]);
    if (edit.number === 102) text = (contents[file] ?? '').replace(queryPath, "export const pathOf = value => value.split('?')[0];");
    if (edit.number === 108) text = (contents[file] ?? '').replace('escaped = true', 'escaped = false');
    recording.files = { [file]: text };
    if (edit.number === 103) recording.first = { [file]: text.replace('trace = false', 'trace = true') };
  }
}
