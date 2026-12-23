import { createServer } from 'node:http';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptedModel } from '@future-agi/omega-core/testing';
import { createCrew } from '../src/crew/agents.js';
import { loadConfig } from '../src/config.js';
import { createTools } from '../src/pipeline/tools.js';
import { withRecoveryNight } from './fixtures/pipeline-recovery.js';
import { Unavailable } from '../src/durable/errors.js';
import { change, config, crewWith, fakeGit, free, inspectionInput, planInput } from './fixtures/crew-data.js';
import { temporary } from './helpers.js';

const outages = [
  { error: { code: 'server_is_overloaded', message: 'Our servers are currently overloaded. Please try again later.' }, retryAfterMs: undefined },
  { error: { code: 'server_is_overloaded', message: 'Our servers are currently overloaded; retry after 356000ms' }, retryAfterMs: 356000 },
  { error: { code: 'server_is_overloaded', message: 'Please wait', retryAfterMs: 17 }, retryAfterMs: 17 },
  { error: { code: 'rate_limit_exceeded', message: 'Please wait', headers: { 'retry-after': '12' } }, retryAfterMs: 12000 },
  { error: { message: 'rate limit; retry after 2 seconds' }, retryAfterMs: 2000 },
  { error: { message: 'rate limit' }, headers: { 'Retry-After': '1.5' }, retryAfterMs: 1500 },
  { error: 'The server is overloaded; retry after 3ms', retryAfterMs: 3 },
  { error: 'Please wait', code: 503, retryAfterMs: undefined },
  ...['server_error', 'internal_error', 'internal_server_error', 'service_unavailable', 'service_unavailable_error', 'api_error', 'rate_limit_exceeded'].flatMap(label =>
    ['type', 'code'].map(key => ({ error: { [key]: label, message: 'Please wait' }, retryAfterMs: undefined }))),
  ...['code', 'status'].map(key => ({ error: { [key]: 503, message: 'Please wait' }, retryAfterMs: undefined })),
];

it('ranks through createTools with default model prices and records nonzero spend', async () => {
  const inputs = [change(1), change(2)];
  let calls = 0;
  const server = createServer((request, response) => {
    calls++;
    request.resume();
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ id: 'rank', object: 'chat.completion', model: 'gpt-6.1-terra',
      choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(calls === 1 ? { groups: [{ risk: 'conflict', names: inputs.map(input => input.name) }] }
        : { order: inputs.map(input => ({ name: input.name, why: 'Useful rollback' })) }) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 } }));
  });
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a loopback server address');
    await withRecoveryNight(async (world, root) => {
      const defaults = loadConfig({ OMEGA_BASE_URL: `http://127.0.0.1:${String(address.port)}/v1`, OMEGA_API_KEY: 'local-fixture' }, root);
      const { target, durable, workspace, github, sonar, lessons } = world.tools;
      const tools = await createTools(defaults, target, { durable, workspace, github, sonar, lessons,
        stateRoot: root, traceFile: join(root, 'trace.json'), priceTable: defaults.priceTable });
      const ranking = await tools.crew.rankChanges(inputs);
      expect(ranking.source).toBe('crew');
      expect(ranking.order.map(entry => entry.name)).toEqual(inputs.map(input => input.name));
      expect(tools.crew.spent().microDollars).toBeGreaterThan(0);
      expect(tools.crew.spentMicros()).toBeGreaterThan(0);
      expect(calls).toBeGreaterThan(0);
    });
  } finally {
    await new Promise<void>((resolve, reject) => { server.close(error => { if (error) reject(error); else resolve(); }); });
  }
});

describe('Status-200 body errors', () => {
  it.each(outages)('propagates an overload or rate limit with its retry time: %j', async ({ error, retryAfterMs, ...metadata }) => {
    const response = { content: JSON.stringify({ verdict: 'no_objection' }), raw: { ...metadata, error } };
    const provider = scriptedModel({ id: 'test', ...free, turns: [response, response] });
    const crew = await crewWith(provider);
    await expect(crew.planUndo(planInput)).rejects.toMatchObject({ name: 'Unavailable', retryAfterMs });
    await expect(crew.inspectUndo(inspectionInput)).rejects.toMatchObject({ name: 'Unavailable', retryAfterMs });
    expect(provider.calls).toBe(2);
    expect(crew.spent()).toEqual({ microDollars: 0, unknownCalls: 0 });
    expect(crew.spentMicros()).toBe(0);
  });

  it.each(['Invalid schema', 'Invalid connection schema'])('keeps an invalid_schema body an ordinary failure: %s', async message => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [{
      content: JSON.stringify({ verdict: 'no_objection' }), raw: { error: { code: 'invalid_schema', message } },
    }] });
    const crew = await crewWith(provider);
    const result = crew.inspectUndo(inspectionInput);
    await expect(result).rejects.toThrow(`Model request failed: HTTP 400 ${message}`);
    await expect(result).rejects.not.toBeInstanceOf(Unavailable);
    expect(provider.calls).toBe(1);
    expect(crew.spent()).toEqual({ microDollars: 0, unknownCalls: 0 });
    expect(crew.spentMicros()).toBe(0);
  });

  it.each([502, 504, 524])('keeps status %i in the body as an unknown call', async status => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [{ content: '', raw: { error: { status, message: 'Please wait' } } }] });
    const crew = await crewWith(provider);
    const result = crew.planUndo(planInput);
    await expect(result).rejects.toBeInstanceOf(Unavailable);
    await expect(result).rejects.toThrow(`HTTP ${String(status)}`);
    expect(crew.spent()).toEqual({ microDollars: 0, unknownCalls: 1 });
    expect(crew.spentMicros()).toBe(108000);
  });

  it.each([400, 401, 422])('keeps numeric status %i a refusal even with outage words', async code => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [{ content: '', raw: { error: { code, message: 'Connection timeout' } } }] });
    const crew = await crewWith(provider);
    const result = crew.planUndo(planInput);
    await expect(result).rejects.toThrow(`HTTP ${String(code)}`);
    await expect(result).rejects.not.toBeInstanceOf(Unavailable);
    expect(crew.spent()).toEqual({ microDollars: 0, unknownCalls: 0 });
  });

  it.each(['', '<html>proxy error</html>'])('treats an unreadable status-200 envelope as an outage: %j', async body => {
    let calls = 0;
    const server = createServer((request, response) => {
      calls += 1;
      request.resume();
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(body);
    });
    await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected a loopback server address');
      const crew = createCrew({ config: { ...config, baseUrl: `http://127.0.0.1:${String(address.port)}/v1` },
        hub: { git: fakeGit }, traceFile: join(await temporary(), 'trace.json') });
      await expect(crew.planUndo(planInput)).rejects.toBeInstanceOf(Unavailable);
      await expect(crew.inspectUndo(inspectionInput)).rejects.toBeInstanceOf(Unavailable);
      expect(calls).toBe(2);
      expect(crew.spent()).toEqual({ microDollars: 0, unknownCalls: 2 });
    } finally {
      await new Promise<void>((resolve, reject) => { server.close(error => { if (error) reject(error); else resolve(); }); });
    }
  });

  it('retains explicitly reported usage even when the body carries an error', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [{ content: '', usage: { inputTokens: 100, outputTokens: 20 },
      raw: { error: { message: 'server_is_overloaded: Our servers are currently overloaded.' } },
    }] });
    const crew = await crewWith(provider);
    await expect(crew.planUndo(planInput)).rejects.toBeInstanceOf(Unavailable);
    expect(crew.spent()).toEqual({ microDollars: 120, unknownCalls: 0 });
    expect(crew.spentMicros()).toBe(120);
  });

  it('keeps incomplete body-error usage unknown instead of treating it as not billed', async () => {
    const provider = scriptedModel({ id: 'test', ...free, turns: [{ content: '', usage: { inputTokens: 100 },
      raw: { error: { message: 'rate limit' } },
    }] });
    const crew = await crewWith(provider);
    await expect(crew.planUndo(planInput)).rejects.toBeInstanceOf(Unavailable);
    expect(crew.spent()).toEqual({ microDollars: 0, unknownCalls: 1 });
    expect(crew.spentMicros()).toBe(108000);
  });
});
