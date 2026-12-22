import { test } from 'node:test';

void test('crash', () => { process.exit(17); });
