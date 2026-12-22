import { expect, test } from 'vitest';
import { fileRoles, parseTarget } from '../src/target/target.js';
import { targetInput } from './fixtures/repo.js';

test('File roles give tests precedence over source and keep other files separate', () => {
  expect(fileRoles(['README.md', 'src/a.mjs', 'src/test.mjs', 'src/a.mjs'],
    { source: ['src/**'], tests: ['**/*test*'] })).toEqual({
    source: ['src/a.mjs'], tests: ['src/test.mjs'], other: ['README.md'],
  });
});

test('Paths that leave the repository are refused', () => {
  for (const path of ['../outside', '/outside', 'C:/outside', 'src/../../outside', 'src\\outside', '{src,../outside}/**']) {
    expect(() => parseTarget({ ...targetInput, source: [path] }), path).toThrow();
  }
});

test('Unknown target keys are refused instead of silently ignored', () => {
  expect(() => parseTarget({ ...targetInput, testFile: ['test/*.mjs'] })).toThrow();
});

test('Unknown check keys are refused instead of silently ignored', () => {
  expect(() => parseTarget({ ...targetInput, checks: [{ name: 'lint', args: ['lint.mjs'], arg: 'typo' }] })).toThrow();
});

test('The force exit flag is refused because it can drop tests', () => {
  for (const flag of ['--test-force-exit', '--test-force-exit=true']) {
    expect(() => parseTarget({ ...targetInput, runTest: [...targetInput.runTest, flag] })).toThrow();
  }
});

test('A test command needs exactly one file and reporter placeholder', () => {
  expect(() => parseTarget({ ...targetInput, runTest: ['--test-timeout=8000', '{file}', '{file}', '{reporter}'] })).toThrow();
  expect(() => parseTarget({ ...targetInput, runTest: ['--test-timeout=8000', '{file}'] })).toThrow();
});

test('A test command needs a positive timeout', () => {
  expect(() => parseTarget({ ...targetInput, runTest: ['{file}', '{reporter}'] })).toThrow();
  expect(() => parseTarget({ ...targetInput, runTest: ['--test-timeout=0', '{file}', '{reporter}'] })).toThrow();
});
