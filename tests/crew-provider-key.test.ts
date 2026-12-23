import { afterEach, expect, it, vi } from 'vitest';
import { createProviderFromModel } from '@future-agi/omega-core';
import { createModels } from '../src/crew/models.js';
import { modelQuestion } from '../src/cli/model-question.js';
import { config } from './fixtures/crew-data.js';

vi.mock('@future-agi/omega-core', async original => ({ ...await original<typeof import('@future-agi/omega-core')>(), createProviderFromModel: vi.fn() }));
afterEach(() => vi.resetAllMocks());
it('uses the explicit Omega key with no base URL in both doctor and the crew', async () => {
  const generate = vi.fn(() => Promise.resolve({ content: [{ type: 'text', text: 'OK' }] }));
  vi.mocked(createProviderFromModel).mockReturnValue({ id: 'openai:test', honorsMaxOutputTokens: true, generate } as unknown as ReturnType<typeof createProviderFromModel>);
  const apiKey = 'explicit-omega-key';
  expect(await modelQuestion({ OMEGA_MODEL: 'openai:test', OMEGA_API_KEY: apiKey })).toBe(0);
  createModels({ ...config, model: 'openai:test', inspectorModel: 'openai:inspector', apiKey });
  expect(vi.mocked(createProviderFromModel).mock.calls).toHaveLength(3);
  for (const [, options] of vi.mocked(createProviderFromModel).mock.calls) expect(options).toMatchObject({ apiKey });
});
