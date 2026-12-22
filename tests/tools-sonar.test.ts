import { createServer, type ServerResponse } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { SonarClient, type SonarOptions } from '../src/sonar/client.js';
import { Unavailable } from '../src/durable/errors.js';
import { liveMeasures, legacyMeasures, noNewLines, bothPeriods, emptyPeriods } from './fixtures/tools-sonar.js';

const head = 'a'.repeat(40);
const old = 'b'.repeat(40);
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of cleanups.splice(0)) await close(); });
function json(response: ServerResponse, data: unknown, status = 200): void {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(data));
}
async function server(handler: (url: URL, response: ServerResponse, authorization: string | undefined) => void): Promise<string> {
  const instance = createServer((request, response) => { handler(new URL(request.url ?? '/', 'http://localhost'), response, request.headers.authorization); });
  await new Promise<void>(done => { instance.listen(0, '127.0.0.1', done); });
  cleanups.push(() => new Promise<void>((done, reject) => { instance.closeAllConnections(); instance.close(error => { if (error) reject(error); else done(); }); }));
  const address = instance.address();
  if (!address || typeof address === 'string') throw new Error('Missing local test server address');
  return `http://127.0.0.1:${String(address.port)}`;
}
function client(hostUrl: string, options: Partial<SonarOptions> = {}): SonarClient {
  return new SonarClient({ project: 'example', hostUrl, sleep: () => Promise.resolve(), ...options });
}
function analysis(response: ServerResponse, commit = head): void {
  json(response, { pullRequests: [{ key: '7', commit: { sha: commit } }] });
}
function gate(response: ServerResponse, status = 'OK'): void {
  json(response, { component: { measures: [
    { metric: 'alert_status', value: status }, { metric: 'quality_gate_details', value: JSON.stringify({ level: status, conditions: [] }) },
    { metric: 'new_lines', period: { value: '12' } },
  ] } });
}

describe('SonarQube REST client', () => {
  it.each([429, 500])('retries HTTP %s before using the response', async status => {
    let calls = 0;
    const host = await server((_url, response) => {
      calls++;
      if (calls <= 2) { response.setHeader('Retry-After', '1'); json(response, {}, status); }
      else json(response, { analyses: [] });
    });
    const waits: number[] = [];
    await client(host, { sleep: ms => { waits.push(ms); return Promise.resolve(); }, random: () => 0 }).assertProject();
    expect(calls).toBe(3);
    expect(waits[0]).toBeGreaterThanOrEqual(1000);
  });

  it('waits for the exact analysed commit', async () => {
    let polls = 0;
    const host = await server((url, response) => {
      if (url.pathname.endsWith('project_analyses/search')) json(response, { analyses: [] });
      else analysis(response, ++polls === 1 ? old : head);
    });
    await client(host).waitForPullRequest({ number: 7, commit: head });
    expect(polls).toBe(2);
  });

  it('reports a stale analysis as unavailable after the deadline', async () => {
    const host = await server((url, response) => {
      if (url.pathname.endsWith('project_analyses/search')) json(response, { analyses: [] });
      else analysis(response, old);
    });
    await expect(client(host).waitForPullRequest({ number: 7, commit: head, timeoutMs: 20 })).rejects.toBeInstanceOf(Unavailable);
  });

  it.each(['OK', 'NONE', 'ERROR', 'WARN'])('reports %s without treating NONE as a pass', async status => {
    const host = await server((url, response) => {
      if (url.pathname.endsWith('project_analyses/search')) json(response, { analyses: [] });
      else if (url.pathname.endsWith('/list')) analysis(response);
      else gate(response, status);
    });
    const result = await client(host).gate({ number: 7, commit: head });
    expect(result.status).toBe(status);
    expect(result.newLines).toBe(12);
  });

  it.each([false, true])('reports NONE when the analysis has no alert_status measure (details: %s)', async withDetails => {
    const host = await server((url, response) => {
      if (url.pathname.endsWith('project_analyses/search')) json(response, { analyses: [] });
      else if (url.pathname.endsWith('/list')) analysis(response);
      else json(response, { component: { measures: withDetails ? [
        { metric: 'quality_gate_details', value: JSON.stringify({ level: 'OK', conditions: [] }) },
      ] : [] } });
    });
    expect(await client(host).gate({ number: 7, commit: head })).toEqual({ status: 'NONE', conditions: [], newLines: null });
  });

  it.each([
    ['live periods', liveMeasures, 162], ['legacy period', legacyMeasures, 12], ['no new lines', noNewLines, null],
    ['first period takes precedence', bothPeriods, 162], ['empty periods use the legacy form', emptyPeriods, 12],
  ] as const)('reads the real service measures: %s', async (_name, data, newLines) => {
    const host = await server((url, response) => {
      if (url.pathname.endsWith('project_analyses/search')) json(response, { analyses: [] });
      else if (url.pathname.endsWith('/list')) analysis(response);
      else json(response, data);
    });
    const result = await client(host).gate({ number: 7, commit: head });
    expect(result.status).toBe('ERROR');
    expect(result.newLines).toBe(newLines);
    expect(result.conditions).toEqual([{ metric: 'new_coverage', op: 'LT', level: 'ERROR', actual: '', error: '80', period: 1 }]);
  });

  it.each(['', 'unknown', '-1', '1.5', 'Infinity', '9007199254740992'])('rejects an invalid new-lines count (%j)', async value => {
    const host = await server((url, response) => {
      if (url.pathname.endsWith('project_analyses/search')) json(response, { analyses: [] });
      else if (url.pathname.endsWith('/list')) analysis(response);
      else json(response, { component: { measures: [
        ...noNewLines.component.measures, { metric: 'new_lines', periods: [{ index: 1, value }] },
      ] } });
    });
    await expect(client(host).gate({ number: 7, commit: head })).rejects.toThrow('invalid new lines');
  });

  it('rejects an analysis that changes while gate details are read', async () => {
    let reads = 0;
    const host = await server((url, response) => {
      if (url.pathname.endsWith('project_analyses/search')) json(response, { analyses: [] });
      else if (url.pathname.endsWith('/list')) analysis(response, reads++ === 0 ? head : old);
      else gate(response);
    });
    await expect(client(host).gate({ number: 7, commit: head })).rejects.toBeInstanceOf(Unavailable);
  });

  it.each([401, 403, 404])('stops immediately for HTTP %s', async status => {
    let calls = 0;
    const host = await server((_url, response) => { calls++; json(response, {}, status); });
    await expect(client(host).assertProject()).rejects.toThrow(/permission/iu);
    expect(calls).toBe(1);
  });

  it('rejects unknown response shapes', async () => {
    const host = await server((_url, response) => { json(response, { unknown: true }); });
    await expect(client(host).assertProject()).rejects.toThrow('unknown response shape');
  });

  it('reads every issue page and refuses oversized result sets', async () => {
    let tooMany = false;
    const pages: string[] = [];
    const host = await server((url, response) => {
      if (url.pathname.endsWith('project_analyses/search')) { json(response, { analyses: [] }); return; }
      const page = url.searchParams.get('p') ?? '';
      pages.push(page);
      json(response, { total: tooMany ? 10001 : 3, issues: [{ key: page, rule: 'ts:S1', message: 'Bug', component: 'example:src/a.ts', line: 1, type: 'BUG', severity: 'MAJOR' }] });
    });
    expect(await client(host).issues({ number: 7 })).toHaveLength(3);
    expect(pages).toEqual(['1', '2', '3']);
    tooMany = true;
    await expect(client(host).issues({ number: 7 })).rejects.toThrow('more than 10000');
  });

  it('sends an optional token only to the configured host and refuses redirects', async () => {
    let leaked = false;
    const other = await server((_url, response) => { leaked = true; json(response, { analyses: [] }); });
    const host = await server((_url, response, authorization) => {
      expect(authorization).toBe('Bearer test-sonar-token');
      response.writeHead(302, { Location: other }); response.end();
    });
    await expect(client(host, { token: 'test-sonar-token' }).assertProject()).rejects.toBeInstanceOf(Unavailable);
    expect(leaked).toBe(false);
  });
});
