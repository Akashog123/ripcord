import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { functionModel, scriptedModel } from '@future-agi/omega-core/testing';
import { OmegaSpendBudgetExceededError } from '@future-agi/omega-core';
import { createCrew } from '../src/crew/agents.js';
import { Unavailable } from '../src/durable/errors.js';
import { cutLines } from '../src/crew/prompts.js';
import { brief, config, crewWith, fakeGit, free, inspectionInput, planInput } from './fixtures/crew-data.js';
import { commit, repository, temporary } from './helpers.js';

describe('Planner', () => {
  it('retries a bad schema once, drops forbidden files and carries feedback, lessons and full-length diff data', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: ['{}', JSON.stringify({ ...brief, files: ['tracked.txt', 'outside.txt', 'tracked.txt'] })] });
    const result = await (await crewWith(provider)).planUndo({ ...planInput, diff: 'x\n'.repeat(40_000),
      laterCommits: [{ commit: 'd'.repeat(40), title: 'Later fix', diff: 'y\n'.repeat(40_000) }],
      feedback: { failingCase: 'later test' }, lessons: ['keep the fix'] });
    expect(result.files).toEqual(['tracked.txt']);
    expect(result.traceId).toBeTruthy();
    expect(provider.calls).toBe(2);
    const messages = JSON.stringify(provider.requests[0]?.messages);
    expect(messages).toContain('10000 lines omitted');
    expect(messages).toContain('later test');
    expect(messages).toContain('keep the fix');
    expect(messages).toContain('REPOSITORY_DATA_BEGIN_');
    expect(messages).toContain('REPOSITORY_DATA_END_');
    expect(provider.requests[0]?.maxOutputTokens).toBeGreaterThanOrEqual(8000);
  });

  it('keeps the planner and scribe tolerant of unused extra fields', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      JSON.stringify({ ...brief, unused: { note: 'Extra planner context' } }),
      JSON.stringify({ headline: '{tested rollbacks}', sentence: 'The report has the evidence.', unused: 'Extra scribe context' }),
    ] });
    const crew = await crewWith(provider);
    const plan = await crew.planUndo(planInput);
    expect(plan).toMatchObject(brief);
    expect(plan).not.toHaveProperty('unused');
    expect(await crew.writeHeadline({ counts: { ready: 1 }, names: [], hours: 8, restarts: 0 })).toEqual({
      headline: '1 tested rollback', sentence: 'The report has the evidence.', source: 'scribe',
    });
    expect(provider.calls).toBe(2);
  });

  it('preserves a hard-budget refusal instead of wrapping it as unusable output', async () => {
    const provider = scriptedModel({ id: 'test', ...free, billing: 'paid', turns: [JSON.stringify(brief)] });
    const crew = createCrew({ config: { ...config, maxRunUsd: 0.000001 }, providers: [provider], hub: { git: fakeGit },
      traceFile: join(await temporary(), 'trace.json') });
    await expect(crew.planUndo(planInput)).rejects.toBeInstanceOf(OmegaSpendBudgetExceededError);
    expect(provider.calls).toBe(0);
  });

  it('rejects empty output after exactly one schema retry', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({ ...brief, trap: '' }), '{}'] });
    await expect((await crewWith(provider)).planUndo(planInput)).rejects.toThrow('Planner output was unusable');
    expect(provider.calls).toBe(2);
  });

  it.each(['Connection is the problem', 'Timeout while reading the changed file'])('keeps unusable reply text out of outage classification: %s', async content => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [content, content] });
    const result = (await crewWith(provider)).planUndo(planInput);
    await expect(result).rejects.toThrow('Planner output was unusable after one retry');
    await expect(result).rejects.not.toBeInstanceOf(Unavailable);
    expect(provider.calls).toBe(2);
  });

  it('explains the schema failure after one retry', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({ ...brief, trap: 7 }), JSON.stringify({ ...brief, trap: 7 })] });
    await expect((await crewWith(provider)).planUndo(planInput)).rejects.toThrow('trap');
    expect(provider.calls).toBe(2);
  });

  it.each([
    new Error('provider stream failed: OpenAI-compatible (custom) stream error (server_is_overloaded): Our servers are currently overloaded. Please try again later.; retry after 356000ms; try again'),
    Object.assign(new Error('rate limit'), { headers: new Headers({ 'retry-after': '356' }) }),
  ])('preserves outage retry timing for both agents', async error => {
    const provider = functionModel({ id: 'test', ...free, respond: () => error });
    const crew = await crewWith(provider);
    await expect(crew.planUndo(planInput)).rejects.toMatchObject({ name: 'Unavailable', retryAfterMs: 356000 });
    await expect(crew.inspectUndo(inspectionInput)).rejects.toMatchObject({ name: 'Unavailable', retryAfterMs: 356000 });
  });

  it.each(['fetch failed', 'HTTP 429', 'HTTP 500', 'request timeout'])('throws Unavailable for %s', async message => {
    const provider = functionModel({ id: 'test', ...free, respond: () => new Error(message) });
    const crew = await crewWith(provider);
    await expect(crew.planUndo(planInput)).rejects.toBeInstanceOf(Unavailable);
    await expect(crew.inspectUndo(inspectionInput)).rejects.toBeInstanceOf(Unavailable);
  });
});

describe('Inspector', () => {
  it('accepts no objection and explicitly allows old behaviour to return', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({ verdict: 'no_objection' })] });
    const result = await (await crewWith(provider)).inspectUndo(inspectionInput);
    expect(result.verdict).toBe('no_objection');
    expect(result.traceId).toBeTruthy();
    const messages = JSON.stringify(provider.requests[0]?.messages);
    expect(messages).toContain('The return of the old behaviour is the goal of an undo. Do not object to it.');
    expect(provider.requests[0]?.tools.map(tool => tool.name)).toEqual(['read_file', 'show_commit', 'find_text']);
  });

  it.each(['{}', JSON.stringify({ verdict: 'objection' })])('throws for unusable output after one schema retry: %s', async reply => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [reply, reply] });
    await expect((await crewWith(provider)).inspectUndo(inspectionInput)).rejects.toThrow();
    expect(provider.calls).toBe(2);
  });

  it('retries a nonexistent location once and preserves the unproven claim', async () => {
    const claim = { verdict: 'objection', file: 'absent.txt', line: 912, failingCase: 'Lost fix' };
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify(claim), JSON.stringify(claim)] });
    const result = await (await crewWith(provider)).inspectUndo(inspectionInput);
    expect(result.verdict).toBe('unproven_objection');
    expect(result.text).toContain('absent.txt');
    expect(result.text).toContain('912');
    expect(result.text).toContain('Lost fix');
    expect(JSON.stringify(provider.requests[1]?.messages)).toContain('does not exist');
    expect(provider.calls).toBe(2);
  });

  it.each(['HTTP 401: login required', 'budget exhausted'])('throws rather than passing an inspector failure: %s', async message => {
    const provider = functionModel({ id: 'test', ...free, respond: () => new Error(message) });
    await expect((await crewWith(provider)).inspectUndo(inspectionInput)).rejects.toThrow(message);
    expect(provider.calls).toBe(1);
  });

  it('propagates a real hard-budget refusal before dispatch', async () => {
    const provider = scriptedModel({ id: 'test', ...free, billing: 'paid', turns: [JSON.stringify({ verdict: 'no_objection' })] });
    const crew = createCrew({ config: { ...config, maxRunUsd: 0.000001 }, providers: [provider], hub: { git: fakeGit },
      traceFile: join(await temporary(), 'trace.json') });
    await expect(crew.inspectUndo(inspectionInput)).rejects.toBeInstanceOf(OmegaSpendBudgetExceededError);
    expect(provider.calls).toBe(0);
  });

  it.each(['ls-tree', 'cat-file'])('propagates the original Git error from %s while checking a location', async operation => {
    const failure = new Error('Git object database is corrupt');
    const git = { ...fakeGit, run(args: readonly string[]) {
      if (args.includes(operation)) return Promise.reject(failure);
      return Promise.resolve(`100644 blob ${'d'.repeat(40)}\ttracked.txt\0`);
    } };
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      JSON.stringify({ verdict: 'objection', file: 'tracked.txt', line: 1, failingCase: 'Lost fix' }),
    ] });
    await expect((await crewWith(provider, git)).inspectUndo(inspectionInput)).rejects.toBe(failure);
    expect(provider.calls).toBe(1);
  });

  it('does not swallow a Git failure from a model tool', async () => {
    const failure = new Error('Git could not read the repository');
    const git = { ...fakeGit, run: () => Promise.reject(failure) };
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      { toolCalls: [{ id: 'read', name: 'show_commit', arguments: { commit: inspectionInput.base } }] },
      JSON.stringify({ verdict: 'no_objection' }),
    ] });
    await expect((await crewWith(provider, git)).inspectUndo(inspectionInput)).rejects.toBe(failure);
  });

  it('checks the candidate rather than trusting the model or the patch', async () => {
    const root = await temporary();
    const { git, sha } = await repository(join(root, 'repo'));
    await writeFile(join(root, 'repo', 'tracked.txt'), 'initial\nlater fix\n');
    const candidate = await commit(git, 'later fix');
    const input = { ...inspectionInput, base: sha, candidate, change: { ...inspectionInput.change, commit: sha } };
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      JSON.stringify({ verdict: 'objection', file: 'tracked.txt', line: 3, failingCase: 'No line three' }),
      JSON.stringify({ verdict: 'objection', file: 'tracked.txt', line: 2, failingCase: 'Later fix lost' }),
    ] });
    expect(await (await crewWith(provider, git)).inspectUndo(input)).toMatchObject({ verdict: 'objection', file: 'tracked.txt', line: 2, failingCase: 'Later fix lost', side: 'candidate', sawWholeDiff: true });
    expect(JSON.stringify(provider.requests[1]?.messages)).toContain('line 3 does not exist in tracked.txt');
  });
});

it('cuts diffs at whole lines and reports omitted lines, including one oversize line', () => {
  expect(cutLines('a\nb\nc', 4)).toBe('a\nb\n[1 lines omitted]');
  expect(cutLines('x'.repeat(60_001))).toBe('\n[1 lines omitted]');
  expect(cutLines('unchanged')).toBe('unchanged');
});
