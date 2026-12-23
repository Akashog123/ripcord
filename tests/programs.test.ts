import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import { expect, test } from 'vitest';
import { findProgram } from '../src/process/programs.js';
import { baseEnv } from '../src/process/run-process.js';
import { temporary } from './helpers.js';

test('finds real programs as absolute paths and rejects missing ones', () => {
  expect(isAbsolute(findProgram('git', baseEnv(process.env)))).toBe(true);
  expect(findProgram(process.execPath, {})).toBe(process.execPath);
  expect(() => findProgram('ripcord-nonexistent-executable', {})).toThrow('not found');
});

test.each(['git', 'ps', 'powershell'])('names the missing program %s', name => {
  expect(() => findProgram(name, {})).toThrow(`${name} was not found in PATH`);
});

test('does not expose the local folder of a missing configured program', async () => {
  const root = await temporary();
  const name = process.platform === 'win32' ? 'tirion.exe' : 'tirion';
  expect(() => findProgram(join(root, 'private-person', name), {})).toThrow(`${name} was not found at its configured path`);
  try { findProgram(join(root, 'private-person', name), {}); }
  catch (error) {
    expect(String(error)).not.toContain(root);
    expect(String(error)).not.toContain('private-person');
  }
});

test('respects PATH order, case-insensitive variable names and Windows PATHEXT', async () => {
  const root = await temporary();
  const first = join(root, 'first');
  const second = join(root, 'second folder');
  await mkdir(first);
  await mkdir(second);
  const name = process.platform === 'win32' ? 'fixture.EXE' : 'fixture';
  const program = join(second, name);
  await writeFile(program, 'fixture');
  await chmod(program, 0o755);
  expect(findProgram('fixture', { Path: `${first}${delimiter}"${second}"`, pathext: '.EXE;.CMD' })).toBe(program);
  expect(() => findProgram('fixture', { PATH: `.${delimiter}relative-folder` })).toThrow('not found');
  await mkdir(join(first, name));
  expect(findProgram('fixture', { PATH: `${first}${delimiter}${second}`, PATHEXT: '.EXE' })).toBe(program);
});

test.runIf(process.platform !== 'win32')('ignores a non-executable PATH file', async () => {
  const path = await temporary();
  await writeFile(join(path, 'fixture'), 'not executable');
  await chmod(join(path, 'fixture'), 0o600);
  expect(() => findProgram('fixture', { PATH: path })).toThrow('not found');
});
