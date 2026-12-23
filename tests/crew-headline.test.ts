import { describe, expect, it } from 'vitest';
import { scriptedModel } from '@future-agi/omega-core/testing';
import { crewWith, free } from './fixtures/crew-data.js';
import { validHeadline, templateHeadline } from '../src/crew/headline.js';

const facts = { counts: { ready: 11, hard: 4 }, names: ['c-1234567890', '#123'], hours: 8, restarts: 0 };

it.each(['merged', 'merging', 'merge', 'deployed', 'deploying', 'deployment', 'released', 'release', 'shipping', 'shipped', 'landed', 'approved', 'fixed', 'fixes', 'roll out', 'rolled out', 'rollout', 'production'])('refuses an unsupported action claim: %s', word => {
  expect(validHeadline(`We ${word} {tested rollbacks} into main`, facts)).toBe(false);
});

describe('Scribe', () => {
  it.each([
    [{ ready: 11, readyHard: 4 }, '11 tested rollbacks are waiting, 4 of them beyond what Git can undo'],
    [{ ready: 0, readyHard: 0 }, 'No rollback was ready this night'],
    [{ ready: 1 }, '1 tested rollback is waiting'],
    [{ ready: 1, readyHard: 1 }, '1 tested rollback is waiting, and Git could not do it alone'],
    [{ ready: 11, readyHard: 0 }, '11 tested rollbacks are waiting'],
  ])('provides a grounded template for %j', async (counts, headline) => {
    expect(templateHeadline({ ...facts, counts }).headline).toBe(headline);
    const provider = scriptedModel({ id: 'test', ...free, turns: [new Error('temporarily unavailable')] });
    expect(await (await crewWith(provider)).writeHeadline({ ...facts, counts })).toMatchObject({ source: 'template', headline });
  });

  it('does not ask the scribe to describe readiness when no rollback is ready', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({
      headline: 'Rollbacks are ready for every change', sentence: 'Every check passed.',
    })] });
    const result = await (await crewWith(provider)).writeHeadline({ ...facts, counts: { ready: 0, checked: 11 } });
    expect(result).toMatchObject({ source: 'template', headline: 'No rollback was ready this night' });
    expect(result.reason).toBeTruthy();
    expect(provider.calls).toBe(0);
  });

  it.each([1, 11])('renders grounded placeholders with the right word forms for %i', async ready => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({
      headline: '{tested rollbacks} are ready, {of these Git could not do}.', sentence: '{changes checked} in {hours worked}.',
    })] });
    expect(await (await crewWith(provider)).writeHeadline({ ...facts, counts: { ready, readyHard: 4, checked: ready } })).toMatchObject({
      source: 'scribe', headline: `${String(ready)} tested rollback${ready === 1 ? '' : 's'} are ready, 4 of these Git could not do.`,
      sentence: `${String(ready)} change${ready === 1 ? '' : 's'} checked in 8 hours worked.`,
    });
    const instructions = JSON.stringify(provider.requests[0]?.messages);
    expect(instructions).toContain('{tested rollbacks} are ready, {of these Git could not do}.');
    expect(instructions).toContain('{changes checked} in {hours worked}.');
  });

  it.each(['headline', 'sentence'] as const)('refuses false claims outside placeholders in the %s', async field => {
    const refused = ['{changes checked} are ready to pull.', '{changes checked}, {of these Git could not do}.',
      'Every check passed.', 'All other changes were rolled back.', '{of these Git could not do}, {tested rollbacks}.',
      '{tested rollbacks}, {changes checked}, {of these Git could not do}.'];
    for (const text of refused) {
      const reply = JSON.stringify({ headline: '{tested rollbacks}', sentence: 'The report has the evidence.', [field]: text });
      const provider = scriptedModel({ id: 'test', ...free, turns: [reply, reply] });
      const result = await (await crewWith(provider)).writeHeadline({ ...facts, counts: { ready: 11, readyHard: 4, checked: 12 } });
      expect(result.source).toBe('template');
      expect(result.reason).toContain('refused');
      expect(provider.calls).toBe(2);
    }
  });

  it.each(['ready', 'tested', 'passed', 'pass', 'passes', 'verified', 'succeeded', 'works', 'all', 'every', 'each', 'none', 'any', 'nothing', 'everything'])('refuses the unsupported assertion %s', async word => {
    const reply = JSON.stringify({ headline: `{changes checked} ${word}.`, sentence: 'The report has the evidence.' });
    const provider = scriptedModel({ id: 'test', ...free, turns: [reply, reply] });
    expect((await (await crewWith(provider)).writeHeadline({ ...facts, counts: { ready: 11, checked: 11 } })).source).toBe('template');
    expect(provider.calls).toBe(2);
  });

  it.each(['is ready', 'are ready'])('allows %s directly after the tested-rollbacks placeholder', async phrase => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({
      headline: `{tested rollbacks} ${phrase}.`, sentence: 'The report has the evidence.',
    })] });
    expect((await (await crewWith(provider)).writeHeadline(facts)).headline).toBe(`11 tested rollbacks ${phrase}.`);
    expect(provider.calls).toBe(1);
  });

  it('renders every allowed placeholder and singular wording', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({
      headline: '{tested rollbacks}, {of these Git could not do}, {changes checked}, {must not be pulled}.',
      sentence: '{tangled}, {needs a person}, {hours worked}, {restarts}.',
    })] });
    expect(await (await crewWith(provider)).writeHeadline({ counts: { ready: 1, readyHard: 1, checked: 1, brings_back: 1, tangled: 1, not_checked: 1 },
      names: [], hours: 1, restarts: 1 })).toMatchObject({
      source: 'scribe', headline: '1 tested rollback, 1 of these Git could not do, 1 change checked, 1 must not be pulled.',
      sentence: '1 tangled rollback, 1 needs a person, 1 hour worked, 1 restart.',
    });
  });

  it('requires the ready count in the headline, not just the sentence, on both attempts', async () => {
    const reply = JSON.stringify({ headline: 'Rollback review summary', sentence: '{tested rollbacks}.' });
    const provider = scriptedModel({ id: 'test', ...free, turns: [reply, reply] });
    expect(await (await crewWith(provider)).writeHeadline({ ...facts, counts: { ready: 9, readyHard: 4 } })).toMatchObject({
      source: 'template', headline: '9 tested rollbacks are waiting, 4 of them beyond what Git can undo',
    });
    expect(provider.calls).toBe(2);
    for (const request of provider.requests) expect(JSON.stringify(request.messages)).toContain('The headline must contain {tested rollbacks}');
  });

  it('retries an ungrounded answer once with corrective instructions', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      JSON.stringify({ headline: '8 rollbacks are ready', sentence: 'The report has the evidence.' }),
      JSON.stringify({ headline: '{tested rollbacks}', sentence: 'The report has the evidence.' }),
    ] });
    expect(await (await crewWith(provider)).writeHeadline(facts)).toMatchObject({ source: 'scribe', headline: '11 tested rollbacks' });
    expect(provider.calls).toBe(2);
    expect(JSON.stringify(provider.requests[1]?.messages)).toContain('previous answer was refused');
  });

  it.each([
    '12 tested rollbacks', '11 safe rollbacks', '11 guaranteed rollbacks', '11 proven rollbacks',
    '11 rollbacks\u2014tested', '11 tested for #999', '11 for c-invented', '11 tested. 4 remain.',
    'x'.repeat(141), '   ', '8 rollbacks are ready', 'two tested rollbacks', 'a dozen tested rollbacks', 'Twenty-one tested rollbacks', 'ONE tested rollback',
    '{tested rollbacks} are safe', '{tested rollbacks} for c-invented', '{invented}', '{__proto__}', '{restarts}', '{must not be pulled}',
    '{tested rollbacks} are ready. More remain.', '{tested rollbacks', '{{tested rollbacks}}',
  ])('uses a template instead of %s', async headline => {
    const reply = JSON.stringify({ headline, sentence: 'The report has the evidence.' });
    const provider = scriptedModel({ id: 'test', ...free, turns: [reply, reply] });
    const result = await (await crewWith(provider)).writeHeadline(facts);
    expect(result.source).toBe('template');
    expect(result.headline).toBe('11 tested rollbacks are waiting');
    expect(provider.calls).toBe(2);
  });

  it.each(['headline', 'sentence'] as const)('enforces the %s limit after substitution', async field => {
    const reply = JSON.stringify({ headline: '{tested rollbacks}', sentence: 'The report has the evidence.',
      [field]: `${'x'.repeat(field === 'headline' ? 112 : 212)} {tested rollbacks}`, });
    const provider = scriptedModel({ id: 'test', ...free, turns: [reply, reply] });
    expect((await (await crewWith(provider)).writeHeadline({ ...facts, counts: { ready: Number.MAX_SAFE_INTEGER } })).source).toBe('template');
    expect(provider.calls).toBe(2);
  });

  it.each(['99 were tested.', 'Two were tested.', '{restarts} recorded.', '{unknown} recorded.'])('refuses an ungrounded sentence: %s', async sentence => {
    const reply = JSON.stringify({ headline: '{tested rollbacks}', sentence });
    const provider = scriptedModel({ id: 'test', ...free, turns: [reply, reply] });
    expect((await (await crewWith(provider)).writeHeadline(facts)).source).toBe('template');
    expect(provider.calls).toBe(2);
  });

  it('uses a template for a model outage without retrying the service', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [new Error('HTTP 503')] });
    expect((await (await crewWith(provider)).writeHeadline(facts)).source).toBe('template');
    expect(provider.calls).toBe(1);
  });
});
