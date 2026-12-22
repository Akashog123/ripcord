import { existsSync } from 'node:fs';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';
import { Unavailable } from '../src/durable/errors.js';
import { endProcessesUnder } from '../src/process/leftovers.js';
import { assertAvailable, eventText, runSuite } from '../src/rehearse/suite.js';
import { target, withDirectory, writeUpdates } from './fixtures/repo.js';
import { file, record } from './fixtures/results.js';

vi.setConfig({ testTimeout: 90_000 });

async function fixture(root: string, name: string): Promise<void> {
  await mkdir(join(root, 'test'));
  await copyFile(resolve(`tests/fixtures/rehearse-cases/${name}.mjs`), join(root, 'test/a.mjs'));
}

test('Passing and failing tests retain skip and todo results without trusting standard output', async () => {
  await withDirectory(async root => {
    await fixture(root, 'basic');
    const result = await runSuite({ folder: root, target });
    expect(result.files[0]?.state).toBe('complete');
    expect(result.files[0]?.tests).toHaveLength(9);
    expect(result.files[0]?.tests.filter(entry => entry.status === 'pass')).toHaveLength(6);
    expect(result.files[0]?.tests.filter(entry => entry.status === 'fail')).toHaveLength(1);
    expect(result.files[0]?.tests.filter(entry => entry.status === 'skip')).toHaveLength(1);
    expect(result.files[0]?.tests.filter(entry => entry.status === 'todo')).toHaveLength(1);
    expect(result.files[0]?.tests.some(entry => entry.name === 'fake')).toBe(false);
  });
});

test('A hang retains its running test and leaves no child process behind', async () => {
  await withDirectory(async root => {
    await fixture(root, 'hang');
    const result = await runSuite({ folder: root, target, fileTimeoutMs: 1800 });
    expect(result.files[0]).toMatchObject({ state: 'hung', running: { name: 'hang' } });
    expect(await endProcessesUnder(root)).toEqual({ ended: [], survived: [], foreign: [] });
    await rm(root, { recursive: true });
    expect(existsSync(root)).toBe(false);
  });
});

test('A crash preserves the test identity already written by the reporter', async () => {
  await withDirectory(async root => {
    await fixture(root, 'crash');
    const result = await runSuite({ folder: root, target });
    expect(result.files[0]).toMatchObject({ state: 'crashed', exitCode: 17, running: { name: 'crash' } });
  });
});

test('An immediate process exit is a crash even before the reporter has recorded a test', async () => {
  await withDirectory(async root => {
    await fixture(root, 'early-crash');
    const result = await runSuite({ folder: root, target });
    expect(result.files[0]).toMatchObject({ state: 'crashed', exitCode: 17, running: null, tests: [] });
  });
});

test('A process exit in the middle preserves earlier results without inventing later results', async () => {
  await withDirectory(async root => {
    await fixture(root, 'middle-exit');
    const result = await runSuite({ folder: root, target });
    expect(result.files[0]).toMatchObject({ state: 'crashed', exitCode: 17, running: { name: 'exit in the middle' } });
    expect(result.files[0]?.tests.find(entry => entry.name === 'before')?.status).toBe('pass');
    expect(result.files[0]?.tests.some(entry => entry.name === 'after')).toBe(false);
  });
});

test('A file that does not exit after its last baseline test is complete with a note', async () => {
  await withDirectory(async root => {
    await writeUpdates(root, { 'test/a.mjs': "import { test } from 'node:test';\ntest('last', () => { setInterval(() => {}, 1000); });\n" });
    const result = await runSuite({ folder: root, target, fileTimeoutMs: 1800,
      baseline: { files: [file([record('last')])] } });
    expect(result.files[0]).toMatchObject({ state: 'complete', note: 'did not exit', running: null });
    expect(result.files[0]?.tests).toMatchObject([{ name: 'last', status: 'pass' }]);
  });
});

test('A missing test file is reported as a crash', async () => {
  await withDirectory(async root => {
    const result = await runSuite({ folder: root, target, files: ['test/missing.mjs'] });
    expect(result.files[0]).toMatchObject({ file: 'test/missing.mjs', state: 'crashed', tests: [], output: 'Test file is missing' });
  });
});

test('The target receives an empty home without the parent private environment', async () => {
  await withDirectory(async root => {
    await writeUpdates(root, { '.env': 'RIPCORD_FIXTURE_PRIVATE=from-target\n', 'test/a.mjs': `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { readdirSync } from 'node:fs';
test('clean environment', () => {
  assert.equal(process.env.NODE_OPTIONS, undefined);
  assert.equal(process.env.RIPCORD_FIXTURE_PRIVATE, undefined);
  assert.deepEqual(readdirSync(homedir()), []);
});
` });
    const previous = { NODE_OPTIONS: process.env.NODE_OPTIONS, RIPCORD_FIXTURE_PRIVATE: process.env.RIPCORD_FIXTURE_PRIVATE };
    try {
      process.env.NODE_OPTIONS = '--invalid-fixture-option';
      process.env.RIPCORD_FIXTURE_PRIVATE = 'fixture-only';
      const result = await runSuite({ folder: root, target });
      expect(result.files[0]).toMatchObject({ state: 'complete', tests: [{ name: 'clean environment', status: 'pass' }] });
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) Reflect.deleteProperty(process.env, key);
        else process.env[key] = value;
      }
    }
  });
});

test('Two suites requested at the same time wait for each other', async () => {
  await withDirectory(async root => {
    const lock = JSON.stringify(join(root, 'exclusive.lock'));
    const text = `import { test } from 'node:test';
import { closeSync, openSync, unlinkSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
test('exclusive', async () => {
  const fd = openSync(${lock}, 'wx');
  try { await setTimeout(80); } finally { closeSync(fd); unlinkSync(${lock}); }
});
`;
    const roots = [join(root, 'one'), join(root, 'two')];
    for (const folder of roots) await writeUpdates(folder, { 'test/a.mjs': text });
    const results = await Promise.all(roots.map(folder => runSuite({ folder, target })));
    for (const result of results) expect(result.files[0]).toMatchObject({ state: 'complete', tests: [{ status: 'pass' }] });
  });
});

test('An already aborted suite rejects without starting a file', async () => {
  await withDirectory(async root => {
    const reason = new Error('cancelled before start');
    await expect(runSuite({ folder: root, target, signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
  });
});

test('Aborting a running suite rejects with the abort reason and stops its process', async () => {
  await withDirectory(async root => {
    await writeUpdates(root, { 'test/a.mjs': `import { test } from 'node:test';
import { writeFileSync } from 'node:fs';
test('wait', async () => { writeFileSync('started', 'yes'); await new Promise(() => { setInterval(() => {}, 1000); }); });
` });
    const controller = new AbortController();
    const reason = new Error('cancelled while running');
    const result = runSuite({ folder: root, target, signal: controller.signal });
    const rejection = expect(result).rejects.toBe(reason);
    let started = false;
    try {
      const deadline = performance.now() + 5000;
      while (!existsSync(join(root, 'started')) && performance.now() < deadline) await delay(10);
      started = existsSync(join(root, 'started'));
    } finally { controller.abort(reason); }
    await rejection;
    expect(started).toBe(true);
    expect(await endProcessesUnder(root)).toEqual({ ended: [], survived: [], foreign: [] });
  });
});

test('Returned test names and failure messages are redacted', async () => {
  await withDirectory(async root => {
    const secret = 'ghp_fixtureOnlyNotARealToken';
    await writeUpdates(root, { 'test/a.mjs': `import { test } from 'node:test';\ntest('${secret}', () => { throw new TypeError('${secret}'); });\n` });
    const result = await runSuite({ folder: root, target });
    expect(result.files[0]?.tests).toMatchObject([{ name: '[redacted]', message: '[redacted]', errorName: 'TypeError' }]);
    expect(JSON.stringify(result)).not.toContain(secret);
  });
});

test('Raw event files are deleted as soon as they are read', async () => {
  await withDirectory(async root => {
    const path = join(root, 'events.jsonl');
    await writeUpdates(root, { 'events.jsonl': 'raw events' });
    expect(await eventText(path)).toBe('raw events');
    expect(existsSync(path)).toBe(false);
    expect(await eventText(path)).toBe('');
  });
});

test('Low memory is unavailable rather than a red test', () => {
  for (const exitCode of [-1073741523, 0xC000012D]) {
    expect(() => { assertAvailable({ exitCode, stdout: '', stderr: '' }); }).toThrow(Unavailable);
  }
  for (const message of ['VirtualAlloc failed', 'Zone Allocation failed']) {
    expect(() => { assertAvailable({ exitCode: 1, stdout: '', stderr: message }); }).toThrow(Unavailable);
  }
});
