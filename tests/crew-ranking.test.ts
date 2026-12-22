import { describe, expect, it } from 'vitest';
import { functionModel, scriptedModel } from '@future-agi/omega-core/testing';
import { change, crewWith, free, survey } from './fixtures/crew-data.js';

describe('Dispatcher', () => {
  it('lists missing, unknown and double names then repairs the last answer', async () => {
    const changes = [change(1), change(2), change(3)];
    const bad = JSON.stringify({ order: [
      { name: change(1).name, why: 'first' }, { name: change(1).name, why: 'double' }, { name: 'c-unknown', why: 'invented' },
    ] });
    const provider = scriptedModel({ id: 'test', ...free, turns: [survey, bad, bad] });
    const result = await (await crewWith(provider)).rankChanges(changes);
    expect(result.source).toBe('crew');
    expect(result.order.map(row => row.name)).toEqual([change(1).name, change(3).name, change(2).name]);
    expect(result.repaired).toEqual(expect.arrayContaining(['c-unknown', change(1).name, change(2).name, change(3).name]));
    const retry = JSON.stringify(provider.requests[2]?.messages);
    expect(retry).toContain('Missing, unknown or double names');
    expect(retry).toContain(change(2).name);
  });

  it('ranks the 150 newest and appends older changes, with an array rather than a long input string', async () => {
    const changes = Array.from({ length: 155 }, (_, i) => ({ ...change(i + 1), title: 'x'.repeat(500) }));
    const provider = functionModel({ id: 'test', ...free, respond: request => {
      const text = JSON.stringify(request.messages);
      if (text.includes('Group changes by rollback risk')) return survey;
      return JSON.stringify({ order: changes.slice(5).map(item => ({ name: item.name, why: 'selected' })) });
    } });
    const result = await (await crewWith(provider)).rankChanges(changes);
    expect(result.source).toBe('crew');
    expect(result.order.slice(-5).map(item => item.name)).toEqual(changes.slice(0, 5).reverse().map(item => item.name));
    expect(result.order).toHaveLength(155);
    expect(provider.calls).toBe(2);
    expect(provider.requests.every(request => (request.maxOutputTokens ?? 0) >= 16_000)).toBe(true);
  });

  it.each(['network down', 'HTTP 429', 'HTTP 503', 'request timeout', 'invalid answer'])('never stops ranking for %s', async message => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [new Error(message)] });
    const result = await (await crewWith(provider)).rankChanges([change(1), change(2)]);
    expect(result.source).toBe('newest first');
    expect(result.reason).toContain(message);
    expect(result.order.map(item => item.name)).toEqual([change(2).name, change(1).name]);
  });

  it('uses no model for an empty queue', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [survey] });
    expect((await (await crewWith(provider)).rankChanges([])).order).toEqual([]);
    expect(provider.calls).toBe(0);
  });
});
