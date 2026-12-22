import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { scriptedModel } from '@future-agi/omega-core/testing';
import { crewWith, fakeGit, free, inspectionInput } from './fixtures/crew-data.js';
import { commit, repository, temporary } from './helpers.js';

const notice = 'The diff was cut after 60,000 characters; use the tools to read the rest';
const claim = { verdict: 'objection', file: 'tracked.txt', line: 2, failingCase: 'The rollback deleted a later fix' };

describe('Inspector location sides', () => {
  it.each(['deleted', 'shortened', 'empty'])('accepts a base location when the candidate file is %s', async state => {
    const root = await temporary();
    const path = join(root, 'repo');
    const { git, sha } = await repository(path);
    await writeFile(join(path, 'tracked.txt'), 'initial\nlater fix\n');
    const base = await commit(git, 'Later fix');
    if (state === 'deleted') await git.run(['rm', '--', 'tracked.txt']);
    else await writeFile(join(path, 'tracked.txt'), state === 'empty' ? '' : 'initial\n');
    const candidate = await commit(git, 'Candidate rollback');
    const input = { ...inspectionInput, base, candidate, change: { ...inspectionInput.change, commit: sha } };
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify(claim)] });
    expect(await (await crewWith(provider, git)).inspectUndo(input)).toMatchObject({ ...claim, side: 'base', sawWholeDiff: true });
    expect(provider.calls).toBe(1);
    expect(JSON.stringify(provider.requests[0]?.messages)).toContain('use the base to locate lost content');
  });

  it('prefers the candidate when the location exists on both sides', async () => {
    const root = await temporary();
    const { git, sha } = await repository(join(root, 'repo'));
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({ ...claim, line: 1 })] });
    expect(await (await crewWith(provider, git)).inspectUndo({ ...inspectionInput, base: sha, candidate: sha }))
      .toMatchObject({ verdict: 'objection', side: 'candidate', line: 1, sawWholeDiff: true });
    expect(provider.calls).toBe(1);
  });

  it('propagates a Git failure while looking for the base location', async () => {
    const failure = new Error('Base tree could not be read');
    const git = { ...fakeGit, run(args: readonly string[]) {
      return args.includes(inspectionInput.base) ? Promise.reject(failure) : Promise.resolve('');
    } };
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify(claim)] });
    await expect((await crewWith(provider, git)).inspectUndo(inspectionInput)).rejects.toBe(failure);
    expect(provider.calls).toBe(1);
  });
});

describe('Inspector diff visibility', () => {
  it.each(['changeDiff', 'rollbackDiff'] as const)('discloses truncation of %s in the prompt and result', async field => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({ verdict: 'no_objection' })] });
    const result = await (await crewWith(provider)).inspectUndo({ ...inspectionInput, [field]: `${'x\n'.repeat(30_000)}OMITTED_TAIL` });
    expect(result).toMatchObject({ verdict: 'no_objection', sawWholeDiff: false });
    expect(result).not.toHaveProperty('side');
    const messages = JSON.stringify(provider.requests[0]?.messages);
    expect(messages).toContain(notice);
    expect(messages).toContain('lines omitted');
    expect(messages).not.toContain('OMITTED_TAIL');
  });

  it.each(['', 'x'.repeat(59_999), 'x'.repeat(60_000), '[9 lines omitted]'])('reports an uncut diff as whole (case %#)', async diff => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({ verdict: 'no_objection' })] });
    const result = await (await crewWith(provider)).inspectUndo({ ...inspectionInput, changeDiff: diff, rollbackDiff: diff });
    expect(result).toMatchObject({ verdict: 'no_objection', sawWholeDiff: true });
    expect(JSON.stringify(provider.requests[0]?.messages)).not.toContain(notice);
  });

  it('keeps the disclosure and partial-diff flag through a location retry', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify(claim), JSON.stringify(claim)] });
    const result = await (await crewWith(provider)).inspectUndo({ ...inspectionInput, rollbackDiff: 'x'.repeat(60_001) });
    expect(result).toMatchObject({ verdict: 'unproven_objection', sawWholeDiff: false });
    expect(result).not.toHaveProperty('side');
    expect(result.text).toContain('candidate or base');
    expect(provider.calls).toBe(2);
    for (const request of provider.requests) expect(JSON.stringify(request.messages)).toContain(notice);
  });

  it('returns partial-diff metadata with a validated objection', async () => {
    const root = await temporary();
    const { git, sha } = await repository(join(root, 'repo'));
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({ ...claim, line: 1 })] });
    expect(await (await crewWith(provider, git)).inspectUndo({ ...inspectionInput, base: sha, candidate: sha, changeDiff: 'x'.repeat(60_001) }))
      .toMatchObject({ verdict: 'objection', side: 'candidate', sawWholeDiff: false });
  });
});
