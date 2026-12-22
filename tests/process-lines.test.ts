import { expect, test } from 'vitest';
import { OutputLines } from '../src/process/lines.js';
import { createRedactor } from '../src/redact.js';

const secret = 'private-fragment-'.repeat(6);
const text = 'BEGIN ' + secret + ' ' + 'x'.repeat(1000) + ' ' + secret + '\nEND\n';

test.each([1, 37, 4096])('a cut callback retains safe following lines across %i-byte chunks', size => {
  const lines: string[] = [];
  const redact = createRedactor([secret]);
  const output = new OutputLines(128, true, line => { lines.push(redact(line)); });
  const bytes = Buffer.from(text);
  for (let start = 0; start < bytes.length; start += size) output.append(bytes.subarray(start, start + size));
  expect(lines).toHaveLength(2);
  output.finish();
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatch(/^BEGIN.*output truncated/su);
  expect(lines[1]).toBe('END');
  expect(lines[0]).not.toContain('private');
  expect(lines[0]).not.toContain('fragment');
  expect(output.truncated).toBe(true);
});

test.each([1, 13, 4096])('multiple oversized lines do not swallow following complete lines with %i-byte chunks', size => {
  const lines: string[] = [];
  const output = new OutputLines(64, false, line => { lines.push(line); });
  const bytes = Buffer.from('a'.repeat(200) + '\nnormal\n' + 'b'.repeat(200) + '\r\nlast\npartial');
  for (let start = 0; start < bytes.length; start += size) output.append(bytes.subarray(start, start + size));
  expect(lines).toHaveLength(4);
  expect(lines[0]).toContain('output truncated');
  expect(lines[1]).toBe('normal');
  expect(lines[2]).toContain('output truncated');
  expect(lines[3]).toBe('last');
  output.finish();
  expect(lines).toHaveLength(4);
  expect(output.truncated).toBe(true);
});

test('ordinary complete lines stay immediate and an unfinished line is not emitted', () => {
  const lines: string[] = [];
  const output = new OutputLines(128, true, line => { lines.push(line); });
  output.append(Buffer.from('first\r'));
  expect(lines).toEqual([]);
  output.append(Buffer.from('\n\nsecond\npartial'));
  expect(lines).toEqual(['first', '', 'second']);
  output.finish();
  expect(lines).toEqual(['first', '', 'second']);
  expect(output.truncated).toBe(false);
});
