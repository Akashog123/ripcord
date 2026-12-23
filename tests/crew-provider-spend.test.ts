import { join } from 'node:path';
import { createProviderFromModel } from '@future-agi/omega-core';
import { expect, it, vi } from 'vitest';
import { createCrew } from '../src/crew/agents.js';
import { brief, config, fakeGit, planInput } from './fixtures/crew-data.js';
import { temporary } from './helpers.js';

it.each([429, 502])('meters a real registry retry provider on every physical request after HTTP %s', async status => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'Try again' } }), { status }))
    .mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ id: 'reply', object: 'chat.completion',
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(brief) } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
    }), { headers: { 'content-type': 'application/json' } })));
  const model = 'groq:llama-3.3-70b-versatile';
  const provider = createProviderFromModel(model, { apiKey: 'fixture-key', env: {}, fetch, providerDefaults: false,
    retry: { maxRetries: 1, baseDelayMs: 1, maxDelayMs: 1, resendGatewayErrorStatus: true } });
  const crew = createCrew({ config: { ...config, model, inspectorModel: model,
    priceTable: { [model]: { inputPerMillionUsd: 1, outputPerMillionUsd: 1 } } }, providers: [provider],
  hub: { git: fakeGit }, traceFile: join(await temporary(), 'trace.json') });
  await expect(crew.planUndo(planInput)).resolves.toMatchObject(brief);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(crew.spent()).toEqual({ microDollars: 120, unknownCalls: status === 502 ? 1 : 0 });
  const reserved = crew.spentMicros() - 120;
  expect(status === 502 ? reserved > 0 : reserved === 0).toBe(true);
  await expect(crew.planUndo(planInput)).resolves.toMatchObject(brief);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(crew.spent()).toEqual({ microDollars: 240, unknownCalls: status === 502 ? 1 : 0 });
  expect(crew.spentMicros()).toBe(240 + reserved);
});
