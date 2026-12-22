import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { functionModel, scriptedModel, startFakeOpenAIServer } from '@future-agi/omega-core/testing';
import { createCrew } from '../src/crew/agents.js';
import { createModels, isModelDown } from '../src/crew/models.js';
import { errorSummary, retryAfterMs } from '../src/crew/errors.js';
import { Unavailable } from '../src/durable/errors.js';
import { brief, change, config, crewWith, fakeGit, free, inspectionInput, planInput } from './fixtures/crew-data.js';
import { temporary } from './helpers.js';

describe('Crew models', () => {
  it.each(['openai:gpt-6.1-terra', 'custom:namespace:model', 'unprefixed'])('sends the wire name and at least 8000 max_tokens for %s', async model => {
    let maxTokens: unknown;
    let wireModel: unknown;
    const price = config.priceTable.test;
    if (!price) throw new Error('Missing fixture price');
    const prefixed = { ...config, model, inspectorModel: model, priceTable: { [model]: price } };
    const server = await startFakeOpenAIServer({ fallback: body => {
      maxTokens = body.max_tokens;
      wireModel = body.model;
      return { content: JSON.stringify(brief) };
    } });
    try {
      const traceFile = join(await temporary(), 'trace.json');
      const crew = createCrew({ config: { ...prefixed, baseUrl: server.baseUrl, apiKey: 'crew-test-key' }, hub: { git: fakeGit }, traceFile });
      expect((await crew.planUndo(planInput)).mustGo).toEqual(brief.mustGo);
      expect(wireModel).toBe(model.slice(model.indexOf(':') + 1));
      const models = createModels({ ...prefixed, baseUrl: server.baseUrl });
      expect(models.providers[0]?.id).toBe(model);
      expect(models.options.spendBudget?.priceTable?.[model]).toEqual(price);
      expect(typeof maxTokens).toBe('number');
      expect(Number(maxTokens)).toBeGreaterThanOrEqual(8000);
      expect(await readFile(traceFile, 'utf8')).not.toContain('crew-test-key');
    } finally { await server.close(); }
  });

  it('does not leak an API key echoed in a provider error to the caller or trace', async () => {
    const apiKey = 'crew-private-test-credential';
    const server = await startFakeOpenAIServer({ fallback: () => ({ status: 401, error: `Rejected credential ${apiKey}; check the configured key` }) });
    try {
      const traceFile = join(await temporary(), 'trace.json');
      const crew = createCrew({ config: { ...config, baseUrl: server.baseUrl, apiKey }, hub: { git: fakeGit }, traceFile });
      await expect(crew.planUndo(planInput)).rejects.toThrow('Model request failed: HTTP 401');
      try { await crew.planUndo(planInput); }
      catch (error) {
        expect(String(error)).not.toContain(apiKey);
        expect(String(error)).toContain('check the configured key');
      }
      expect(await readFile(traceFile, 'utf8')).not.toContain(apiKey);
    } finally { await server.close(); }
  });

  it('throws on a status-200 raw error body instead of trusting its answer text', async () => {
    const apiKey = 'private-crew-raw-key';
    const provider = scriptedModel({ id: 'test', ...free, turns: [{
      content: JSON.stringify({ verdict: 'no_objection' }),
      raw: { error: { message: `Invalid schema: rejected ${apiKey}`, code: 'server_error' } },
    }] });
    const traceFile = join(await temporary(), 'trace.json');
    const crew = createCrew({ config: { ...config, apiKey }, providers: [provider], hub: { git: fakeGit }, traceFile });
    const result = crew.inspectUndo(inspectionInput);
    await expect(result).rejects.toBeInstanceOf(Unavailable);
    await expect(result).rejects.toThrow('Model service unavailable: HTTP 503 Invalid schema: rejected [redacted]');
    expect(provider.calls).toBe(1);
    expect(crew.spent().unknownCalls).toBe(0);
    expect(await readFile(traceFile, 'utf8')).not.toContain(apiKey);
  });

  it('keeps a cleaned, bounded provider reason in Unavailable and in the trace', async () => {
    const apiKey = 'private-crew-outage-key';
    const message = `overloaded: ${apiKey}\nplease retry ${'x'.repeat(300)}`;
    const provider = functionModel({ id: 'test', ...free, respond: () => Object.assign(new Error(message), { status: 503 }) });
    const traceFile = join(await temporary(), 'trace.json');
    const crew = createCrew({ config: { ...config, apiKey }, providers: [provider], hub: { git: fakeGit }, traceFile });
    await expect(crew.planUndo(planInput)).rejects.toMatchObject({ name: 'Unavailable',
      message: `Model service unavailable: ${errorSummary(Object.assign(new Error(message), { status: 503 }), apiKey).slice(0, 200)}` });
    const trace = await readFile(traceFile, 'utf8');
    expect(trace).not.toContain(apiKey);
    expect(trace).toContain('please retry');
  });

  it('sanitizes even an Unavailable thrown directly by a provider', async () => {
    const apiKey = 'provider-unavailable-key';
    const provider = functionModel({ id: 'test', ...free, respond: () => new Unavailable(`overloaded ${apiKey}`, 123) });
    const traceFile = join(await temporary(), 'trace.json');
    const crew = createCrew({ config: { ...config, apiKey }, providers: [provider], hub: { git: fakeGit }, traceFile });
    await expect(crew.planUndo(planInput)).rejects.toMatchObject({ name: 'Unavailable', retryAfterMs: 123,
      message: 'Model service unavailable: overloaded [redacted]' });
    expect(await readFile(traceFile, 'utf8')).not.toContain(apiKey);
  });

  it('returns cleaned failure reasons from both advisory fallbacks', async () => {
    const apiKey = 'private-crew-fallback-key';
    const provider = functionModel({ id: 'test', ...free, respond: () => new Error(`HTTP 401 credential ${apiKey} rejected`) });
    const crew = createCrew({ config: { ...config, apiKey }, providers: [provider], hub: { git: fakeGit },
      traceFile: join(await temporary(), 'trace.json') });
    const ranking = await crew.rankChanges([change()]);
    const headline = await crew.writeHeadline({ counts: { ready: 1 }, names: [], hours: 8, restarts: 0 });
    expect(ranking.source).toBe('newest first');
    expect(headline.source).toBe('template');
    for (const result of [ranking, headline]) {
      expect(result.reason).toContain('HTTP 401');
      expect(result.reason).toContain('rejected');
      expect(result.reason).not.toContain(apiKey);
    }
  });

  it('throws ordinary authentication errors even when their text sounds like an outage', async () => {
    const provider = functionModel({ id: 'test', ...free,
      respond: () => new Error('overloaded wrapper', { cause: Object.assign(new Error('fetch failed'), { status: 401 }) }) });
    await expect((await crewWith(provider)).planUndo(planInput)).rejects.toThrow('Model request failed: HTTP 401');
  });

  it('sets an authoritative price table and output reserve', () => {
    const models = createModels({ ...config, baseUrl: 'http://127.0.0.1:1/v1' });
    expect(models.options.spendBudget).toEqual({ maxRunUsd: 2, priceTable: config.priceTable, reserveOutputTokens: 8000 });
  });

  it.each([
    new Error('network unavailable'), new Error('fetch failed'), new Error('timeout'),
    Object.assign(new Error('limited'), { status: 429 }), Object.assign(new Error('service down'), { statusCode: 503 }),
    Object.assign(new Error('dns'), { code: 'ENOTFOUND' }), new Error('wrapper', { cause: new Error('HTTP 502') }),
  ])('recognizes down errors without exposing their content', error => {
    expect(isModelDown(error)).toBe(true);
  });

  it.each([400, 401, 403, 404, 408, 429, 500, 503, 599, 600])('lets HTTP status %i override outage words anywhere in the chain', status => {
    const expected = status === 408 || status === 429 || status >= 500 && status < 600;
    const error = Object.assign(new Error('fetch failed: overloaded; rate limit; try again later'), { status });
    expect(isModelDown(error)).toBe(expected);
    expect(isModelDown(new Error('provider stream failed: timeout', { cause: error }))).toBe(expected);
    expect(isModelDown(Object.assign(new Error('overloaded'), { response: { status } }))).toBe(expected);
    expect(isModelDown(new Error(`HTTP ${String(status)}: overloaded`))).toBe(expected);
  });

  it.each([200, 201, 301, 399])('checks the body reason rather than HTTP %i alone', status => {
    expect(isModelDown(Object.assign(new Error('overloaded'), { status }))).toBe(true);
    expect(isModelDown(Object.assign(new Error('rate limit'), { status }))).toBe(true);
    expect(isModelDown(Object.assign(new Error('Invalid schema'), { status }))).toBe(false);
    expect(isModelDown(Object.assign(new Error('overloaded'), { status,
      cause: Object.assign(new Error('Invalid schema'), { status: 400 }) }))).toBe(false);
  });

  it.each(['512 tokens', '429 changes', '500 output tokens'])('does not infer an HTTP status from %s', message => {
    expect(isModelDown(new Error(message))).toBe(false);
  });

  it.each(['overloaded', 'rate limit', 'temporarily unavailable', 'try again later', 'provider stream failed'])('recognizes %s as an outage', message => {
    expect(isModelDown(new Error(message))).toBe(true);
  });

  it.each([
    [new Error('retry after 356000ms'), 356000],
    [new Error('retry after 2 seconds'), 2000],
    [new Error('retry after 1.5 minutes'), 90000],
    [Object.assign(new Error('limited'), { headers: new Headers({ 'retry-after': '12' }) }), 12000],
    [Object.assign(new Error('limited'), { response: { headers: { 'Retry-After': '0.5' } } }), 500],
    [new Error('wrapped', { cause: Object.assign(new Error('limited'), { retryAfterMs: 17 }) }), 17],
    [Object.assign(new Error('limited'), { headers: { 'retry-after': 'nonsense' } }), undefined],
  ])('extracts retry timing from %s', (error, expected) => {
    expect(retryAfterMs(error)).toBe(expected);
  });

  it('reads an HTTP date retry-after header', () => {
    const date = Date.now() + 60_000;
    const error = Object.assign(new Error('rate limit'), { headers: { 'retry-after': new Date(date).toUTCString() } });
    expect(retryAfterMs(error)).toBeGreaterThan(58_000);
    expect(retryAfterMs(error)).toBeLessThanOrEqual(60_000);
  });

  it('keeps the underlying provider reason through generic and empty wrappers', () => {
    const failure = Object.assign(new Error('credential secret-key rejected'), { status: 401 });
    const wrapped = new Error('Crew task survey: Kickoff failed.', { cause: new Error('', { cause: failure }) });
    expect(errorSummary(wrapped, 'secret-key')).toBe('HTTP 401 credential [redacted] rejected');
    const cycle = new Error('cyclic provider failure');
    cycle.cause = cycle;
    expect(errorSummary(cycle)).toBe('cyclic provider failure');
  });

  it('redacts before cutting diagnostics to 200 characters and preserves HTTP status', () => {
    const error = Object.assign(new Error(`wrong secret-key ${'x'.repeat(300)}`), { status: 401 });
    const summary = errorSummary(error, 'secret-key');
    const cleaned = `wrong [redacted] ${'x'.repeat(300)}`;
    expect(summary).toBe('HTTP 401 ' + cleaned.slice(0, 200));
    expect(errorSummary(new Error('bad key abc'), 'abc')).not.toContain('abc');
  });

  it('does not treat schema, authentication or budget failures as outages', () => {
    expect(isModelDown(new Error('invalid schema'))).toBe(false);
    expect(isModelDown(Object.assign(new Error('authentication failed'), { status: 401 }))).toBe(false);
    expect(isModelDown(new Error('spend budget exceeded'))).toBe(false);
  });
});
