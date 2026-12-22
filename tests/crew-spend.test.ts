import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { functionModel, scriptedModel } from '@future-agi/omega-core/testing';
import { createCrew } from '../src/crew/agents.js';
import { brief, change, config, crewWith, fakeGit, free, inspectionInput, planInput, survey } from './fixtures/crew-data.js';
import { temporary } from './helpers.js';

const usage = { inputTokens: 100, outputTokens: 20, reasoningTokens: 5 };
const facts = { counts: { ready: 1 }, names: [], hours: 8, restarts: 0 };

describe('Crew spend', () => {
  it('shares the scribe reservation with its corrected headline', async () => {
    let calls = 0;
    const provider = functionModel({ id: 'test', billing: 'paid', honorsMaxOutputTokens: true,
      hardBudget: { estimateInputTokens: () => 100 }, respond: () => {
        calls++;
        return { content: JSON.stringify({ headline: '99 tested rollbacks', sentence: '99 were tested.' }),
          usage: { inputTokens: 100, outputTokens: 100 } };
      } });
    const crew = createCrew({ config: { ...config, maxRunUsd: 0.00025 }, providers: [provider],
      hub: { git: fakeGit }, traceFile: join(await temporary(), 'trace.json') });
    expect((await crew.writeHeadline(facts)).source).toBe('template');
    expect(calls).toBe(1);
  });
  it.each(['schema', 'location'] as const)('shares the inspector reservation across %s retries and resets it for a separate call', async kind => {
    let calls = 0;
    const objection = JSON.stringify({ verdict: 'objection', file: 'missing.txt', line: 1, failingCase: 'A later guard is lost' });
    const provider = functionModel({ id: 'test', billing: 'paid', honorsMaxOutputTokens: true,
      hardBudget: { estimateInputTokens: () => 100 }, respond: () => {
        calls++;
        return { content: kind === 'location' && calls % 2 === 0 ? objection : '{}',
          usage: { inputTokens: 100, outputTokens: 100 } };
      } });
    const crew = createCrew({ config: { ...config, maxRunUsd: kind === 'schema' ? 0.00025 : 0.00065 },
      providers: [provider], hub: { git: fakeGit }, traceFile: join(await temporary(), 'trace.json') });
    await expect(crew.inspectUndo(inspectionInput)).rejects.toThrow();
    const perCall = kind === 'schema' ? 1 : 3;
    expect(calls).toBe(perCall);
    calls = 0;
    await expect(crew.inspectUndo(inspectionInput)).rejects.toThrow();
    expect(calls).toBe(perCall);
  });

  it('shares one reservation between the surveyor and ranker', async () => {
    let calls = 0;
    const provider = functionModel({ id: 'test', billing: 'paid', honorsMaxOutputTokens: true,
      hardBudget: { estimateInputTokens: () => 100 }, respond: () => {
        calls++;
        return { content: survey, usage: { inputTokens: 100, outputTokens: 100 } };
      } });
    const crew = createCrew({ config: { ...config, maxRunUsd: 0.00025 }, providers: [provider],
      hub: { git: fakeGit }, traceFile: join(await temporary(), 'trace.json') });
    expect((await crew.rankChanges([change()])).source).toBe('newest first');
    expect(calls).toBe(1);
  });
  it('adds reported tokens across every role, repeated runs and concurrent calls', async () => {
    const provider = functionModel({ id: 'test', ...free, respond: request => {
      const text = JSON.stringify(request.messages);
      let content = JSON.stringify({ headline: '{tested rollbacks}', sentence: 'The report has the evidence.' });
      if (text.includes('Group changes by rollback risk')) content = survey;
      if (text.includes('Order every change exactly once')) content = JSON.stringify({ order: [{ name: change().name, why: 'recent' }] });
      if (text.includes('Write a rollback brief')) content = JSON.stringify(brief);
      if (text.includes('return of the old behaviour')) content = JSON.stringify({ verdict: 'no_objection' });
      return { content, usage };
    } });
    const crew = await crewWith(provider);
    expect(crew.spentMicros()).toBe(0);
    expect((await crew.rankChanges([change()])).source).toBe('crew');
    expect(crew.spentMicros()).toBe(250);
    await crew.planUndo(planInput);
    await crew.inspectUndo(inspectionInput);
    expect((await crew.writeHeadline(facts)).source).toBe('scribe');
    expect(crew.spentMicros()).toBe(625);
    await Promise.all([crew.planUndo(planInput), crew.planUndo(planInput)]);
    expect(crew.spentMicros()).toBe(875);
  });

  it('counts schema repairs, refused headlines and fallbacks without inventing outage usage', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      { content: '{}', usage }, { content: '{}', usage },
      { content: JSON.stringify({ headline: '99 tested rollbacks', sentence: '99 were tested.' }), usage },
      { content: survey, usage }, new Error('HTTP 503 temporarily unavailable'),
      { content: JSON.stringify({ verdict: 'objection' }), usage }, { content: JSON.stringify({ verdict: 'no_objection' }), usage },
    ] });
    const crew = await crewWith(provider);
    await expect(crew.planUndo(planInput)).rejects.toThrow('Planner output was unusable');
    expect(crew.spentMicros()).toBe(250);
    expect((await crew.writeHeadline(facts)).source).toBe('template');
    expect((await crew.rankChanges([change()])).source).toBe('newest first');
    expect(crew.spentMicros()).toBe(500);
    await crew.inspectUndo(inspectionInput);
    expect(crew.spentMicros()).toBe(750);
  });

  it.each([
    new Error('response body broke off'), new Error('socket closed'), new Error('request timeout'),
    Object.assign(new Error('reset'), { code: 'ECONNRESET' }),
    new Error('wrapped', { cause: Object.assign(new Error('request expired'), { code: 'ETIMEDOUT' }) }),
    new Error('temporarily unavailable'),
    ...[502, 504, 524].flatMap(status => [new Error(`HTTP ${String(status)}`), Object.assign(new Error('Gateway could not confirm delivery'), { status })]),
  ])('retains unknown spend after an ambiguous provider failure: %s', async error => {
    const provider = functionModel({ id: 'test', ...free, respond: () => error });
    const crew = await crewWith(provider);
    await expect(crew.planUndo(planInput)).rejects.toThrow();
    expect(crew.spent()).toEqual({ microDollars: 0, unknownCalls: 1 });
    expect(crew.spentMicros()).toBe(108000);
  });

  it.each([
    ...[400, 401, 403, 404, 408, 422, 429, 503].map(status => Object.assign(new Error('rejected'), { status })), new Error('HTTP 503'),
    Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }),
    new Error('connect ECONNREFUSED 127.0.0.1'), new Error('connection refused'),
    new Error('getaddrinfo ENOTFOUND model.invalid'),
    new Error('wrapped', { cause: Object.assign(new Error('DNS failure'), { code: 'ENOTFOUND' }) }),
    Object.assign(new Error('DNS retry'), { code: 'EAI_AGAIN' }),
  ])('cancels the reserve only for a known rejection or failed connection: %s', async error => {
    const provider = functionModel({ id: 'test', ...free, respond: () => error });
    const crew = await crewWith(provider);
    await expect(crew.planUndo(planInput)).rejects.toThrow();
    expect(crew.spent()).toEqual({ microDollars: 0, unknownCalls: 0 });
    expect(crew.spentMicros()).toBe(0);
  });

  it('prices the inspector separately and rounds only the accumulated total', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      { content: JSON.stringify(brief), usage: { inputTokens: 1, outputTokens: 0 } },
      { content: JSON.stringify(brief), usage: { inputTokens: 1, outputTokens: 0 } },
    ] });
    const inspector = scriptedModel({ id: 'review', ...free, turns: [
      { content: JSON.stringify({ verdict: 'no_objection' }), usage },
    ] });
    const crew = createCrew({ config: { ...config, inspectorModel: 'review', priceTable: {
      test: { inputPerMillionUsd: 0.4, outputPerMillionUsd: 1 },
      review: { inputPerMillionUsd: 2, outputPerMillionUsd: 3 },
    } }, providers: [provider, inspector], hub: { git: fakeGit }, traceFile: join(await temporary(), 'trace.json') });
    await crew.planUndo(planInput);
    await crew.planUndo(planInput);
    expect(crew.spentMicros()).toBe(1);
    await crew.inspectUndo(inspectionInput);
    expect(crew.spentMicros()).toBe(276);
  });

  it('keeps incomplete token usage unknown with a full reservation, including an explicit zero on only one side', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      { content: JSON.stringify(brief), usage: { inputTokens: 2 } },
      { content: JSON.stringify(brief), usage: { outputTokens: 3 } },
      { content: JSON.stringify(brief), usage: { reasoningTokens: 4 } },
      { content: JSON.stringify(brief), usage: {} },
      { content: JSON.stringify(brief), usage: { inputTokens: 0 } },
      { content: JSON.stringify(brief), usage: { outputTokens: 0 } },
      { content: JSON.stringify(brief), usage: { inputTokens: 0, outputTokens: 0 } },
    ] });
    const crew = await crewWith(provider);
    for (const unknownCalls of [1, 2, 3, 4, 5, 6, 6]) {
      await crew.planUndo(planInput);
      expect(crew.spent()).toEqual({ microDollars: 0, unknownCalls });
      expect(crew.spentMicros()).toBe(108000 * unknownCalls);
    }
  });

  it('isolates known and unknown spend for crews sharing a provider', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      { content: JSON.stringify(brief), usage }, JSON.stringify(brief),
      JSON.stringify(brief), { content: JSON.stringify(brief), usage },
    ] });
    const first = await crewWith(provider);
    const second = await crewWith(provider);
    await first.planUndo(planInput);
    await second.planUndo(planInput);
    expect(first.spent()).toEqual({ microDollars: 125, unknownCalls: 0 });
    expect(second.spent()).toEqual({ microDollars: 0, unknownCalls: 1 });
    const reserved = second.spentMicros();
    expect(reserved).toBe(108000);
    await first.planUndo(planInput);
    await second.planUndo(planInput);
    expect(first.spent()).toEqual({ microDollars: 125, unknownCalls: 1 });
    expect(second.spent()).toEqual({ microDollars: 125, unknownCalls: 1 });
    expect(first.spentMicros()).toBe(125 + reserved);
    expect(second.spentMicros()).toBe(125 + reserved);
  });

  it('includes reported usage for tool turns as well as the final answer', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      { toolCalls: [{ id: 'show', name: 'show_commit', arguments: { commit: planInput.base } }],
        usage: { inputTokens: 2, outputTokens: 3 } },
      { content: JSON.stringify(brief), usage },
    ] });
    const crew = await crewWith(provider);
    await crew.planUndo(planInput);
    expect(crew.spentMicros()).toBe(130);
  });

  it('separates unknown usage from the known subtotal and retains the full call reserve for budgeting', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify(brief)] });
    const crew = await crewWith(provider);
    await crew.planUndo(planInput);
    expect(crew.spent()).toEqual({ microDollars: 0, unknownCalls: 1 });
    expect(crew.spentMicros()).toBe(108000);
  });

  it('counts an unpriced answer as unknown even when usage is present', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [{ content: JSON.stringify(brief), usage }] });
    const crew = createCrew({ config: { ...config, priceTable: {} }, providers: [provider], hub: { git: fakeGit },
      traceFile: join(await temporary(), 'trace.json') });
    await crew.planUndo(planInput);
    expect(crew.spent()).toEqual({ microDollars: 0, unknownCalls: 1 });
    expect(crew.spentMicros()).toBe(config.maxRunUsd * 1_000_000);
  });

  it('retains each unknown tool turn and counts the final reported usage separately', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      { toolCalls: [{ id: 'show', name: 'show_commit', arguments: { commit: planInput.base } }] },
      { content: JSON.stringify(brief), usage },
    ] });
    const crew = await crewWith(provider);
    await crew.planUndo(planInput);
    expect(crew.spent()).toEqual({ microDollars: 125, unknownCalls: 1 });
    expect(crew.spentMicros()).toBe(108125);
  });
});
