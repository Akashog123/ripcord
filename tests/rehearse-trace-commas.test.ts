import { expect, test, vi } from 'vitest';
import { traceOf } from '../src/rehearse/trace.js';
import { addedRows } from '../src/rehearse/trace-rows.js';
import { oldTest, ownTest, source, withRepo } from './fixtures/repo.js';

vi.setConfig({ testTimeout: 90_000 });

const entries = ['kSchemaHeaders', 'kSchemaParams', 'kSchemaQuerystring', 'kSchemaBody', 'kSchemaResponse'];
function symbols(rows: string[]): string {
  return source(1) + "const {\n  kRequest,\n  kReply,\n  " + rows.join(',\n  ') + "\n} = require('./symbols.js')\n";
}

test.each([false, true])('A later symbol needs the old last entry comma, renamed: %s', async renamed => {
  await withRepo(async repo => {
    const original = 'src/context.js';
    const parent = await repo.commit('older symbols', { [original]: symbols(['kHandlerTimeout']) });
    const commit = await repo.commit('add five symbols (#7356)', {
      [original]: symbols(['kHandlerTimeout', ...entries]), 'test/a.mjs': oldTest + ownTest,
    });
    const change = await repo.change(commit);
    const file = renamed ? 'src/renamed.js' : original;
    if (renamed) await repo.commit('rename context', { [original]: null, [file]: symbols(['kHandlerTimeout', ...entries]) });
    const base = await repo.commit('later body media types', { [file]: symbols(['kHandlerTimeout', ...entries, 'kSchemaBodyMediaTypes']) });
    const candidate = await repo.commit('undo five symbols', { [file]: symbols(['kHandlerTimeout', 'kSchemaBodyMediaTypes']) });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change, files: [], ...(renamed ? {} : { gitCommit: parent }) });
    expect(trace.left).toEqual([]);
    expect(trace.notRestored).toEqual([]);
    expect(trace.olderLost).toEqual([]);
    const partial = await repo.commit('leave one symbol', { [file]: symbols(['kHandlerTimeout', 'kSchemaHeaders', 'kSchemaBodyMediaTypes']) });
    const bad = await traceOf({ hub: repo.hub, base, candidate: partial, change, files: [], ...(renamed ? {} : { gitCommit: parent }) });
    expect(bad.left).toEqual([{ file, line: 14, text: '  kSchemaHeaders,' }]);
  });
});

test('An object property with its separator comma restores the older property', async () => {
  await withRepo(async repo => {
    const body = (rows: string[]): string => source(1) + 'const options = {\n  ' + rows.join(',\n  ') + '\n}\n';
    const parent = await repo.commit('older object', { 'src/a.mjs': body(['key: value']) });
    const commit = await repo.commit('add option', { 'src/a.mjs': body(['key: value', 'own: true']), 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    const base = await repo.commit('later option', { 'src/a.mjs': body(['key: value', 'own: true', 'later: true']) });
    const candidate = await repo.commit('undo option', { 'src/a.mjs': body(['key: value', 'later: true']) });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change, files: [], gitCommit: parent });
    expect(trace.left).toEqual([]);
    expect(trace.notRestored).toEqual([]);
    expect(trace.olderLost).toEqual([]);
  });
});

test('Undoing removal of the last symbol restores it with a comma for later work', async () => {
  await withRepo(async repo => {
    const parent = await repo.commit('older symbols', { 'src/a.mjs': symbols(['kHandlerTimeout', 'kSchemaHeaders']) });
    const commit = await repo.commit('remove last symbol', { 'src/a.mjs': symbols(['kHandlerTimeout']), 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    const base = await repo.commit('later symbol', { 'src/a.mjs': symbols(['kHandlerTimeout', 'kSchemaBodyMediaTypes']) });
    const candidate = await repo.commit('restore last symbol', { 'src/a.mjs': symbols(['kHandlerTimeout', 'kSchemaHeaders', 'kSchemaBodyMediaTypes']) });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change, files: [], gitCommit: parent });
    expect(trace.left).toEqual([]);
    expect(trace.notRestored).toEqual([]);
    expect(trace.olderLost).toEqual([]);
  });
});

test('An inherited older line restored without its comma is not lost', async () => {
  await withRepo(async repo => {
    const body = (value: number, comma: string): string => source(value) + `const options = {\n  key: value${comma}\n}\n`;
    const parent = await repo.commit('older object', { 'src/a.mjs': body(1, ',') });
    const base = await repo.commit('change value', { 'src/a.mjs': body(2, ','), 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(base);
    const candidate = await repo.commit('undo without trailing comma', { 'src/a.mjs': body(1, '') });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change, files: [], gitCommit: parent });
    expect(trace.notRestored).toEqual([]);
    expect(trace.olderLost).toEqual([]);
  });
});

test('Comma pairs consume one removed row only within their hunk', () => {
  const rows = addedRows('@@ -1 +1,3 @@\n-  key: value  \n+ key: value, \n+ key: value,\n+ key: other,\n'
    + '@@ -8 +10 @@\n- other\n+ key: value,\n');
  expect([...rows.added]).toEqual([2, 3, 10]);
  expect([...rows.restored]).toEqual([1]);
});

test.each(['key:  value,', 'key: value,,', 'key: other,'])('Other text changes are not comma pairs: %s', text => {
  const rows = addedRows(`@@ -1 +1 @@\n-key: value\n+${text}\n`);
  expect([...rows.added]).toEqual([1]);
  expect([...rows.restored]).toEqual([]);
});
