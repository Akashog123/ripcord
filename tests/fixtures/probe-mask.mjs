import assert from 'node:assert/strict';
import { declaredTests } from '../../src/rehearse/test-blocks.ts';

const expression = `const value = a / b${'[0]'.repeat(200)};\ntest('after', () => {});\n`;
assert.deepEqual(declaredTests(expression).map(test => test.name), ['after']);
process.stdout.write('Mask stress passed\n');
