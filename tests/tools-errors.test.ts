import { readFile, readdir } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Unavailable, Verdict } from '../src/durable/errors.js';

describe('tool error types and erasable syntax', () => {
  it.each([null, { reason: 'not good' }])('keeps verdict evidence as plain JSON: %j', evidence => {
    const error = new Verdict(evidence);
    expect(error.name).toBe('Verdict');
    expect(error.evidence).toEqual(evidence);
    expect(error.message).toBe(JSON.stringify(evidence));
  });

  it.each([undefined, Symbol('evidence'), () => undefined, { toJSON: () => undefined }])('uses null when JSON cannot hold the evidence (%#)', evidence => {
    const error = new Verdict(evidence);
    expect(error.message).toBe('null');
    expect(error.evidence).toBe('null');
  });

  it('preserves evidence strings as messages', () => {
    const error = new Verdict('not good');
    expect(error.message).toBe('not good');
    expect(error.evidence).toBe('not good');
  });

  it('never throws while it reports cyclic evidence or a BigInt', () => {
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(new Verdict(cyclic).message).toBe('null');
    expect(new Verdict(1n).message).toBe('null');
  });

  it('preserves the optional retry delay', () => {
    expect(new Unavailable('offline').retryAfterMs).toBeUndefined();
    const error = new Unavailable('offline', 1200);
    expect(error.name).toBe('Unavailable');
    expect(error.message).toBe('offline');
    expect(error.retryAfterMs).toBe(1200);
  });

  it('can strip types without transforming non-erasable TypeScript syntax', async () => {
    const files = ['src/durable/errors.ts'];
    for (const directory of ['tirion', 'github', 'sonar']) {
      const root = join('src', directory);
      for (const file of await readdir(root, { recursive: true })) {
        if (file.endsWith('.ts') && !file.endsWith('.d.ts')) files.push(join(root, file));
      }
    }
    for (const file of files) {
      const source = await readFile(file, 'utf8');
      expect(() => stripTypeScriptTypes(source, { mode: 'strip' }), file).not.toThrow();
    }
  });
});
