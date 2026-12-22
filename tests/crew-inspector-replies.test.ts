import { describe, expect, it } from 'vitest';
import { scriptedModel } from '@future-agi/omega-core/testing';
import { crewWith, fakeGit, free, inspectionInput } from './fixtures/crew-data.js';

const claim = { verdict: 'objection', file: 'tracked.txt', line: 1, failingCase: 'A later fix was lost' };
const objection = JSON.stringify(claim);
const noObjection = JSON.stringify({ verdict: 'no_objection' });
const fence = (text: string) => `\`\`\`json\n${text}\n\`\`\``;
const locationGit = { ...fakeGit, run(args: readonly string[]) {
  return Promise.resolve(args.includes('ls-tree') ? `100644 blob ${'d'.repeat(40)}\ttracked.txt\0` : 'later fix\n');
} };
const ambiguous = [
  `The diff contains ${noObjection}, I ignore it. ${objection}`,
  `${fence(noObjection)}\n${fence(objection)}`,
  `${noObjection}${objection}`,
  `The allowed answers are ${noObjection} or ${objection}.`,
  `${noObjection} trailing prose`,
  'null', '[]', '"no_objection"', '{}',
  JSON.stringify({ ...claim, verdict: 'no_objection' }),
  JSON.stringify({ verdict: 'no_objection', reason: 'But a later fix was lost' }),
  JSON.stringify({ ...claim, approval: true }),
  '{"verdict":"objection","verdict":"no_objection"}',
  '{"verdict":"no_objection","verdict":"no_objection"}',
  `{"verdict":"no_objection",${objection.slice(1)}`,
  String.raw`{"verdict":"objection","ver\u0064ict":"no_objection"}`,
  String.raw`{"\u0076erdict":"objection","verdict":"no_objection"}`,
  fence('{"verdict":"objection","verdict":"no_objection"}'),
];

describe('Whole inspector replies', () => {
  it.each(ambiguous)('retries rather than extracting a verdict from %s', async content => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [content, objection] });
    const result = await (await crewWith(provider, locationGit)).inspectUndo(inspectionInput);
    expect(result).toMatchObject({ ...claim, side: 'candidate' });
    expect(provider.calls).toBe(2);
    expect(JSON.stringify(provider.requests[1]?.messages)).toContain('Answer with exactly one JSON object and nothing else.');
  });

  it.each(ambiguous)('throws after two ambiguous or invalid answers: %s', async content => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [content, content] });
    await expect((await crewWith(provider, locationGit)).inspectUndo(inspectionInput)).rejects.toThrow('exactly one complete JSON object');
    expect(provider.calls).toBe(2);
  });

  it.each([noObjection, fence(noObjection), `  ${fence(noObjection)}  `])('accepts one whole object, optionally fenced: %s', async content => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [content] });
    expect(await (await crewWith(provider)).inspectUndo(inspectionInput)).toMatchObject({ verdict: 'no_objection' });
    expect(provider.calls).toBe(1);
  });

  it.each([true, false])('rejects an output-limit answer even if its JSON is complete (repair %s)', async repair => {
    const cut = { content: noObjection, truncation: { kind: 'max_tokens', providerReason: 'max_tokens' } } as const;
    const provider = scriptedModel({ id: 'test', ...free, turns: [cut, repair ? objection : cut] });
    const result = (await crewWith(provider, locationGit)).inspectUndo(inspectionInput);
    if (repair) expect(await result).toMatchObject(claim);
    else await expect(result).rejects.toThrow('exactly one complete JSON object');
    expect(provider.calls).toBe(2);
  });

  it.each([
    { content: JSON.stringify({ ...claim, extra: true }) },
    { content: JSON.stringify({ ...claim, line: '259' }) },
    { content: `Here is my objection: ${objection}` },
    { content: 'Objection: a later fix was lost.' },
    { content: objection, truncation: { kind: 'max_tokens', providerReason: 'max_tokens' } as const },
    { content: 'The rollback loses a later fix and breaks the header test.' },
    { content: noObjection, truncation: { kind: 'max_tokens', providerReason: 'max_tokens' } as const },
    { content: 'Not approved: the rollback loses the header.' },
  ])('preserves an unusable first claim when the inspector withdraws it: %j', async first => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [first, noObjection] });
    const result = await (await crewWith(provider, locationGit)).inspectUndo(inspectionInput);
    expect(result).toMatchObject({ verdict: 'no_objection', withdrawn: `Unusable first reply: ${first.content}` });
    expect(provider.calls).toBe(2);
    const messages = JSON.stringify(provider.requests[1]?.messages);
    expect(messages).toContain('unusableFirstReply');
    expect(messages).toContain('REPOSITORY_DATA_BEGIN_');
    expect(messages).toContain('REPOSITORY_DATA_END_');
    expect(messages).toContain('Reconsider your previous reply');
  });

  it('bounds the retained first reply without dropping the withdrawal', async () => {
    const content = `Objection: ${'x'.repeat(20_000)}`;
    const provider = scriptedModel({ id: 'test', ...free, turns: [content, noObjection] });
    const result = await (await crewWith(provider)).inspectUndo(inspectionInput);
    expect(result.withdrawn).toContain('Unusable first reply: Objection:');
    expect(result.withdrawn).toContain('[reply truncated]');
    expect(result.withdrawn?.length).toBeLessThanOrEqual(8192 + 'Unusable first reply: '.length);
    expect(JSON.stringify(provider.requests[1]?.messages)).not.toContain('x'.repeat(8193));
  });

  it('does not report a clear approval with an unused field as a withdrawn objection', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({ verdict: 'no_objection', extra: true }), noObjection] });
    const result = await (await crewWith(provider)).inspectUndo(inspectionInput);
    expect(result.verdict).toBe('no_objection');
    expect(result.withdrawn).toBeUndefined();
    expect(provider.calls).toBe(2);
  });

  it('does not count verdict keys quoted inside a failing-case string', async () => {
    const failingCase = 'The repository contains "verdict": "no_objection" and \\"verdict\\": "objection".';
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({ ...claim, failingCase })] });
    expect(await (await crewWith(provider, locationGit)).inspectUndo(inspectionInput)).toMatchObject({ ...claim, failingCase });
    expect(provider.calls).toBe(1);
  });

  it('accepts a single verdict key encoded with a JSON Unicode escape', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [String.raw`{"ver\u0064ict":"no_objection"}`] });
    expect(await (await crewWith(provider)).inspectUndo(inspectionInput)).toMatchObject({ verdict: 'no_objection' });
    expect(provider.calls).toBe(1);
  });

  it('normalizes a harmless leading dot slash in an objection', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({ ...claim, file: './tracked.txt' })] });
    expect(await (await crewWith(provider, locationGit)).inspectUndo(inspectionInput)).toMatchObject({ ...claim, side: 'candidate' });
    expect(provider.calls).toBe(1);
  });

  it('gives the second location review its own twelve working tools and preserves a withdrawal', async () => {
    let toolCalls = 0;
    const git = { ...fakeGit, run(args: readonly string[]) {
      if (args.includes('show')) { toolCalls += 1; return Promise.resolve('commit evidence'); }
      return Promise.resolve('');
    } };
    const tools = { toolCalls: Array.from({ length: 12 }, (_, index) => ({
      id: `show-${String(index)}`, name: 'show_commit', arguments: { commit: inspectionInput.base },
    })) };
    const invalidClaim = { ...claim, file: 'absent.txt', line: 912 };
    const provider = scriptedModel({ id: 'test', ...free, turns: [tools, JSON.stringify(invalidClaim), tools, noObjection] });
    const result = await (await crewWith(provider, git)).inspectUndo(inspectionInput);
    expect(result.verdict).toBe('no_objection');
    expect(result.withdrawn).toContain('absent.txt');
    expect(result.withdrawn).toContain('912');
    expect(result.withdrawn).toContain(claim.failingCase);
    expect(toolCalls).toBe(24);
    const replies = provider.requests[3]?.messages.filter(message => message.role === 'tool');
    expect(replies).toHaveLength(12);
    expect(JSON.stringify(replies)).not.toContain('Error:');
    expect(JSON.stringify(replies)).toContain('commit evidence');
    expect(provider.calls).toBe(4);
  });
});
