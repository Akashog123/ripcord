import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BoundedOutput } from '../src/process/output.js';
import { baseEnv, rawOutput, runProcess } from '../src/process/run-process.js';

const marker = '\n[... output truncated ...]\n';

describe('bounded output accumulation', () => {
  it('loads directly with Node type stripping and no TypeScript loader', async () => {
    const url = pathToFileURL(resolve('src/process/output.ts')).href;
    const script = `import { BoundedOutput } from ${JSON.stringify(url)}; const output = new BoundedOutput(100); output.append(Buffer.from('native')); process.stdout.write(output.text());`;
    const result = await runProcess({ command: process.execPath, args: ['--input-type=module', '-e', script],
      cwd: process.cwd(), env: baseEnv(process.env), timeoutMs: 5_000, redact: rawOutput });
    expect(result).toMatchObject({ exitCode: 0, stdout: 'native', timedOut: false, aborted: false });
    expect(result.spawnError).toBeUndefined();
  });

  it.each([0, 1, 25, 26, 27, 28, 64, 127, 128, 129])('matches a reference accumulator at limit %i', (limit) => {
    const output = new BoundedOutput(limit);
    const chunks: Buffer[] = [];
    for (let index = 0; index < 100; index++) {
      const chunk = Buffer.from(String(index).padStart(3, '0').repeat(index % 13));
      chunks.push(chunk);
      output.append(chunk);
      const complete = Buffer.concat(chunks).toString();
      if (complete.length <= limit) {
        expect(output.text()).toBe(complete);
        expect(output.truncated).toBe(false);
      } else {
        const remaining = Math.max(0, limit - marker.length);
        const head = Math.ceil(remaining / 2);
        const tail = Math.floor(remaining / 2);
        const suffix = tail ? complete.slice(-tail) : '';
        const expected = limit < marker.length ? marker.slice(0, limit)
          : complete.slice(0, head) + marker + suffix;
        expect(output.text()).toBe(expected);
        expect(output.truncated).toBe(true);
      }
    }
  });

  it('preserves Unicode start and end while respecting the encoded byte cap', () => {
    const output = new BoundedOutput(100);
    output.append(Buffer.from('START' + '😀世界'.repeat(100) + 'END'));
    expect(output.text()).toMatch(/^START.*output truncated.*END$/s);
    expect(Buffer.byteLength(output.text())).toBeLessThanOrEqual(100);
  });

  it('handles a multibyte character split across chunks without replacement characters', () => {
    const output = new BoundedOutput(100);
    const bytes = Buffer.from('😀世界');
    for (const byte of bytes) output.append(Buffer.from([byte]));
    expect(output.text()).toBe('😀世界');
    expect(output.truncated).toBe(false);
  });

  it('marks decoding loss and returns stable bounded text on repeated reads', () => {
    const output = new BoundedOutput(100);
    output.append(Buffer.alloc(50, 255));
    const text = output.text();
    expect(output.truncated).toBe(true);
    expect(text).toContain('output truncated');
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(100);
    expect(output.text()).toBe(text);
  });

  it('does not allocate stored output in proportion to all emitted data', () => {
    const output = new BoundedOutput(100);
    const chunk = Buffer.alloc(1024 * 1024, 120);
    for (let index = 0; index < 20; index++) output.append(chunk);
    expect(output.text()).toHaveLength(100);
    expect(output.text()).toContain('output truncated');
  });
});
