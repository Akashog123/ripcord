import { expect, test, vi } from 'vitest';
import { listChanges, type Change } from '../src/changes/history.js';
import { oldTest, ownTest, source, target, withRepo, type Repo, type Updates } from './fixtures/repo.js';

vi.setConfig({ testTimeout: 90_000 });

const id = 'CVE-2020-8192';

test('A merge reads advisory evidence from every merged commit message', async () => {
  await withRepo(async repo => {
    const side = await repo.commit(`Fix ${id}`, { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const tip = await repo.commit('finish regression');
    const base = await repo.commit('Merge pull request #77 from team/repair', {}, [repo.initial, tip]);
    const result = await listChanges({ hub: repo.hub, base, target });
    expect(side).not.toBe(tip);
    expect(result.changes[0]).toMatchObject({ commit: base, flaw: id, flawFrom: 'message' });
  });
});
async function describe(repo: Repo, message: string, updates: Updates = {}): Promise<Change> {
  const commit = await repo.commit(message, { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest, ...updates });
  const result = await listChanges({ hub: repo.hub, base: commit, target: { ...target, limit: 1 } });
  const change = result.changes[0];
  expect(change?.commit).toBe(commit);
  if (!change) throw new Error('Expected an eligible change');
  return change;
}

test.concurrent('An advisory mentioned only in new documentation is not a flaw fix', async () => {
  await withRepo(async repo => {
    const change = await describe(repo, 'move the ajv option (#7273)', { 'docs/warning.md': `Warning about ${id}\n` });
    expect(change).toMatchObject({ flaw: null, flawFrom: null });
  });
});

test.concurrent('Indenting an existing documentation warning is not a flaw fix', async () => {
  await withRepo(async repo => {
    await repo.commit('existing warning', { 'docs/warning.md': `Warning about ${id}\n` });
    const change = await describe(repo, 'move the ajv option (#7273)', { 'docs/warning.md': `  Warning about ${id}\n` });
    expect(change).toMatchObject({ flaw: null, flawFrom: null });
  });
});

test.concurrent('Indenting an advisory in source is not a new flaw fix', async () => {
  await withRepo(async repo => {
    await repo.commit('existing source warning', { 'src/a.mjs': source(1) + `// ${id}\n` });
    const change = await describe(repo, 'reindent warning', { 'src/a.mjs': source(2) + `  // ${id}\n` });
    expect(change).toMatchObject({ flaw: null, flawFrom: null });
  });
});

test.concurrent('An advisory already anywhere in the parent tree is not new code evidence', async () => {
  await withRepo(async repo => {
    await repo.commit('existing README warning', { 'README.md': `Warning about ${id.toLowerCase()}\n` });
    const change = await describe(repo, 'add a regression case', { 'test/a.mjs': oldTest + ownTest + `// ${id}\n` });
    expect(change).toMatchObject({ flaw: null, flawFrom: null });
  });
});

test.concurrent('A new advisory in an added test line is code evidence', async () => {
  await withRepo(async repo => {
    const change = await describe(repo, 'add a regression case', { 'test/a.mjs': oldTest + ownTest + `// ${id}\n` });
    expect(change).toMatchObject({ flaw: id, flawFrom: 'code' });
  });
});

test.concurrent('A new advisory in an added source line is code evidence', async () => {
  await withRepo(async repo => {
    const change = await describe(repo, 'repair validation', { 'src/a.mjs': source(2) + '// GHSA-abcd-1234-efgh\n' });
    expect(change).toMatchObject({ flaw: 'GHSA-abcd-1234-efgh', flawFrom: 'code' });
  });
});

test.concurrent('An advisory in the message counts even if it already exists in the parent', async () => {
  await withRepo(async repo => {
    await repo.commit('existing warning', { 'README.md': `${id}\n` });
    const change = await describe(repo, `repair validation\n\nFixes ${id}`);
    expect(change).toMatchObject({ flaw: id, flawFrom: 'message' });
  });
});

test.concurrent('Message evidence takes precedence over a different new code advisory', async () => {
  await withRepo(async repo => {
    const change = await describe(repo, `Fix ${id}`, { 'test/a.mjs': oldTest + ownTest + '// GHSA-abcd-1234-efgh\n' });
    expect(change).toMatchObject({ flaw: id, flawFrom: 'message' });
  });
});

test.concurrent('A configured merge title counts in the message', async () => {
  await withRepo(async repo => {
    const change = await describe(repo, 'Merge commit from fork\n\nRepair validation');
    expect(change).toMatchObject({ flaw: 'Merge commit from fork', flawFrom: 'message' });
  });
});

test.concurrent('A configured merge title added to code is not an advisory id', async () => {
  await withRepo(async repo => {
    const change = await describe(repo, 'repair validation', { 'src/a.mjs': source(2) + '// Merge commit from fork\n' });
    expect(change).toMatchObject({ flaw: null, flawFrom: null });
  });
});

test.concurrent('Moving an advisory from a removed documentation line into a test is not new evidence', async () => {
  await withRepo(async repo => {
    await repo.commit('existing documentation', { 'docs/warning.md': `${id}\n` });
    const change = await describe(repo, 'move a warning', { 'docs/warning.md': null, 'test/a.mjs': oldTest + ownTest + `// ${id}\n` });
    expect(change).toMatchObject({ flaw: null, flawFrom: null });
  });
});

test.concurrent('An old advisory does not hide a second new id on the same added line', async () => {
  await withRepo(async repo => {
    await repo.commit('existing warning', { 'README.md': `${id}\n` });
    const fresh = 'CVE-2024-10001';
    const change = await describe(repo, 'repair validation', { 'src/a.mjs': source(2) + `// ${id} and ${fresh}\n` });
    expect(change).toMatchObject({ flaw: fresh, flawFrom: 'code' });
  });
});

test.concurrent('A longer advisory id in the parent is not the same id', async () => {
  await withRepo(async repo => {
    await repo.commit('another warning', { 'README.md': `${id}0\n` });
    const change = await describe(repo, 'repair validation', { 'src/a.mjs': source(2) + `// ${id}\n` });
    expect(change).toMatchObject({ flaw: id, flawFrom: 'code' });
  });
});

test.concurrent('An advisory embedded in a parent regression name is still an existing id', async () => {
  await withRepo(async repo => {
    await repo.commit('existing regression name', { 'README.md': `regression_${id}-case\n` });
    const change = await describe(repo, 'repair validation', { 'src/a.mjs': source(2) + `// ${id}\n` });
    expect(change).toMatchObject({ flaw: null, flawFrom: null });
  });
});

test.concurrent('An advisory in a diff filename alone is not code evidence', async () => {
  await withRepo(async repo => {
    const change = await describe(repo, 'repair validation', { [`src/${id}.mjs`]: 'export const fixed = true;\n' });
    expect(change).toMatchObject({ flaw: null, flawFrom: null });
  });
});

test.each(['code', 'docs', 'indent', 'parent'] as const)('A custom advisory pattern obeys code evidence rules: %s', async kind => {
  await withRepo(async repo => {
    if (kind === 'indent') await repo.commit('old warning', { 'src/a.mjs': source(1) + '// SEC-123\n' });
    if (kind === 'parent') await repo.commit('existing custom warning', { 'README.md': 'SEC-123\n' });
    const suffix = { code: '// SEC-123\n', indent: '  // SEC-123\n', docs: '', parent: '// SEC-123\n' }[kind];
    const base = await repo.commit('repair validation', { 'test/a.mjs': oldTest + ownTest,
      'src/a.mjs': source(2) + suffix,
      ...(kind === 'docs' ? { 'README.md': 'SEC-123\n' } : {}) });
    const result = await listChanges({ hub: repo.hub, base, target: { ...target, flaw: ['SEC-[0-9]+'], limit: 1 } });
    expect(result.changes[0]).toMatchObject({ flaw: kind === 'code' ? 'SEC-123' : null,
      flawFrom: kind === 'code' ? 'code' : null });
  });
});
