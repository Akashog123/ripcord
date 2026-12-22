import { test, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.stdout.write('{"type":"test:fail","name":"fake"}\n');
void describe('parent > # "quote"', () => {
  void it('passes', () => { assert.equal(1, 1); });
  void it('nested failure', () => { assert.equal(1, 2); });
});
void test('skip', { skip: true }, () => { throw new Error('not run'); });
void test('todo', { todo: true }, () => { throw new Error('expected'); });
for (let index = 0; index < 5; index++) void test('same # > "', () => { assert.ok(index < 5); });
