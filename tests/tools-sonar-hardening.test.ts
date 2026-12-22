import { describe, expect, it, vi } from 'vitest';
import { SonarClient } from '../src/sonar/client.js';
import { Unavailable } from '../src/durable/errors.js';
import { normalizeIssue } from '../src/sonar/schemas.js';

const head = 'a'.repeat(40);
const snapshot = { key: '7', commit: { sha: head }, analysisDate: '2026-12-22T01:00:00Z', status: { qualityGateStatus: 'OK' } };
function response(value: unknown): Response { return new Response(JSON.stringify(value), { status: 200 }); }
function address(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

describe('SonarQube live response consistency', () => {
  it.each([
    ['filda_dokuwiki:tests/Sitemap/MapperTest.php', 'tests/Sitemap/MapperTest.php'],
    ['other:tests/Sitemap/MapperTest.php', 'other:tests/Sitemap/MapperTest.php'],
    ['tests/Sitemap/MapperTest.php', 'tests/Sitemap/MapperTest.php'],
  ])('returns a repository-relative issue path (%s)', (component, file) => {
    expect(normalizeIssue({ key: 'issue', rule: 'php:S1', message: 'Bug', component, type: 'BUG', severity: 'MAJOR' }, 'filda_dokuwiki').file).toBe(file);
  });

  it.each([
    ['before disagrees', { ...snapshot, status: { qualityGateStatus: 'ERROR' } }, snapshot],
    ['after disagrees', snapshot, { ...snapshot, status: { qualityGateStatus: 'WARN' } }],
    ['date changes', snapshot, { ...snapshot, analysisDate: '2026-12-22T02:00:00Z' }],
    ['date disappears', snapshot, { ...snapshot, analysisDate: undefined }],
  ])('rejects a gate while the analysis is changing (%s)', async (_name, before, after) => {
    let reads = 0;
    const fetcher: typeof fetch = input => {
      const url = address(input);
      if (url.includes('project_analyses')) return Promise.resolve(response({ analyses: [] }));
      if (url.includes('project_pull_requests')) return Promise.resolve(response({ pullRequests: [reads++ === 0 ? before : after] }));
      return Promise.resolve(response({ component: { measures: [
        { metric: 'alert_status', value: 'OK' }, { metric: 'quality_gate_details', value: JSON.stringify({ level: 'OK', conditions: [] }) },
      ] } }));
    };
    const client = new SonarClient({ project: 'example', fetch: fetcher });
    await expect(client.gate({ number: 7, commit: head })).rejects.toMatchObject({ name: 'Unavailable', message: 'SonarQube is still updating this analysis' });
  });

  it('accepts an unchanged analysis with matching gate status', async () => {
    const fetcher: typeof fetch = input => {
      const url = address(input);
      if (url.includes('project_analyses')) return Promise.resolve(response({ analyses: [] }));
      if (url.includes('project_pull_requests')) return Promise.resolve(response({ pullRequests: [snapshot] }));
      return Promise.resolve(response({ component: { measures: [
        { metric: 'alert_status', value: 'OK' }, { metric: 'quality_gate_details', value: JSON.stringify({ level: 'OK', conditions: [] }) },
      ] } }));
    };
    expect((await new SonarClient({ project: 'example', fetch: fetcher }).gate({ number: 7, commit: head })).status).toBe('OK');
  });

  it.each([
    ['OK', 'ERROR', true], ['OK', 'OK', false], ['ERROR', 'ERROR', false], ['OK', undefined, false],
  ] as const)('checks gate %s against condition %s', async (status, level, contradicts) => {
    const fetcher: typeof fetch = input => {
      const url = address(input);
      if (url.includes('project_analyses')) return Promise.resolve(response({ analyses: [] }));
      if (url.includes('project_pull_requests')) return Promise.resolve(response({ pullRequests: [{ ...snapshot, status: { qualityGateStatus: status } }] }));
      return Promise.resolve(response({ component: { measures: [
        { metric: 'alert_status', value: status },
        { metric: 'quality_gate_details', value: JSON.stringify({ level: status, conditions: [
          { metric: 'new_bugs', op: 'GT', level, actual: '1', error: '0' },
        ] }) },
      ] } }));
    };
    const result = new SonarClient({ project: 'example', fetch: fetcher }).gate({ number: 7, commit: head });
    if (contradicts) await expect(result).rejects.toBeInstanceOf(Unavailable);
    else expect((await result).status).toBe(status);
  });

  it.each(['SECURITY', 'RELIABILITY'])('retains all impacts and detects a later %s impact', async softwareQuality => {
    const impacts = [{ softwareQuality: 'MAINTAINABILITY', severity: 'LOW' }, { softwareQuality, severity: 'HIGH' },
      { softwareQuality: 'OTHER', severity: 'INFO' }];
    const fetcher: typeof fetch = input => Promise.resolve(response(address(input).includes('project_analyses') ? { analyses: [] } : {
      total: 1, issues: [{ key: 'issue', rule: 'ts:S1', message: 'Bug', component: 'example:src/a.ts', impacts }],
    }));
    const issues = await new SonarClient({ project: 'example', fetch: fetcher }).issues({ number: 7 });
    expect(issues).toEqual([{ key: 'issue', rule: 'ts:S1', message: 'Bug', file: 'src/a.ts', quality: softwareQuality, severity: 'HIGH', impacts }]);
  });

  it('preserves both security and reliability impacts, including their severities', async () => {
    const impacts = [{ softwareQuality: 'SECURITY', severity: 'HIGH' }, { softwareQuality: 'RELIABILITY', severity: 'MEDIUM' }];
    const fetcher: typeof fetch = input => Promise.resolve(response(address(input).includes('project_analyses') ? { analyses: [] } : {
      total: 1, issues: [{ key: 'issue', rule: 'ts:S1', message: 'Bug', component: 'example:a.ts', type: 'BUG', severity: 'MAJOR', impacts }],
    }));
    const [issue] = await new SonarClient({ project: 'example', fetch: fetcher }).issues({ number: 7 });
    expect(issue).toMatchObject({ impacts, type: 'BUG', severity: 'MAJOR' });
  });

  it('retries a connection dropped while reading a response body', async () => {
    let calls = 0;
    const sleep = vi.fn(() => Promise.resolve());
    const fetcher: typeof fetch = () => {
      calls++;
      return Promise.resolve(calls === 1 ? new Response(new ReadableStream({ start(controller) { controller.error(new TypeError('terminated')); } })) : response({ analyses: [] }));
    };
    await new SonarClient({ project: 'example', fetch: fetcher, sleep }).assertProject();
    expect(calls).toBe(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('retries a deadline that expires while reading a response body', async () => {
    let calls = 0;
    const fetcher: typeof fetch = (_input, init) => {
      calls++;
      if (calls !== 1) return Promise.resolve(response({ analyses: [] }));
      const signal = init?.signal;
      if (!signal) throw new Error('Missing request deadline');
      return Promise.resolve(new Response(new ReadableStream({ start(controller) {
        signal.addEventListener('abort', () => { controller.error(signal.reason); }, { once: true });
      } })));
    };
    await new SonarClient({ project: 'example', fetch: fetcher, requestTimeoutMs: 10, sleep: () => Promise.resolve() }).assertProject();
    expect(calls).toBe(2);
  });

  it('preserves a caller abort during response reading without retrying', async () => {
    const caller = new AbortController();
    const reason = new Error('Caller cancelled');
    const sleep = vi.fn(() => Promise.resolve());
    const fetcher: typeof fetch = () => Promise.resolve(new Response(new ReadableStream({ start(controller) {
      caller.abort(reason);
      controller.error(reason);
    } })));
    await expect(new SonarClient({ project: 'example', fetch: fetcher, sleep }).assertProject(caller.signal)).rejects.toBe(reason);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('does not retry malformed JSON', async () => {
    const sleep = vi.fn(() => Promise.resolve());
    await expect(new SonarClient({ project: 'example', fetch: () => Promise.resolve(new Response('{')), sleep }).assertProject()).rejects.toThrow('invalid JSON');
    expect(sleep).not.toHaveBeenCalled();
  });

  it('bounds retries when the body keeps failing', async () => {
    const fetcher: typeof fetch = () => Promise.resolve(new Response(new ReadableStream({ start(controller) { controller.error(new TypeError('terminated')); } })));
    await expect(new SonarClient({ project: 'example', fetch: fetcher, retryMs: 0 }).assertProject()).rejects.toBeInstanceOf(Unavailable);
  });
});
