import { describe, expect, test } from 'vitest';
import { createRedactor } from '../src/redact.js';

const marker = '[redacted]';

describe('createRedactor', () => {
  test('preserves ordinary text, empty strings, and short known values', () => {
    const redact = createRedactor(['', 'a', 'short']);
    expect(redact('')).toBe('');
    expect(redact('ordinary text, a short value, and https://example.test/path'))
      .toBe('ordinary text, a short value, and https://example.test/path');
    expect(redact('sk- sqp_ squ_ sqa_ ghp_ gho_ github_pat_ Bearer'))
      .toBe('sk- sqp_ squ_ sqa_ ghp_ gho_ github_pat_ Bearer');
  });

  test('redacts every occurrence, including six-character and adjacent values', () => {
    const redact = createRedactor(['abcdef', 'fixture-credential']);
    expect(redact('abcdef fixture-credential abcdefabcdef'))
      .toBe(`${marker} ${marker} ${marker}`);
  });

  test('prefers the longest overlapping secret regardless of input order', () => {
    const redact = createRedactor(['secret', 'secret-long', 'secret-longest']);
    expect(redact('secret-longest secret-long secret'))
      .toBe(`${marker} ${marker} ${marker}`);
  });

  test('escapes regex metacharacters in secrets', () => {
    const secret = String.raw`a.*+?^${'${'}value}()|[]\z`;
    const redact = createRedactor([secret]);
    expect(redact(`before ${secret} after aZZvalue`)).toBe(`before ${marker} after aZZvalue`);
  });

  test('redacts URL encodings, lowercase escapes, form encodings, and raw values', () => {
    const secret = 'fixture pass/+?&=é';
    const encoded = encodeURIComponent(secret);
    const lower = encoded.replaceAll(/%[\dA-F]{2}/gu, (part) => part.toLowerCase());
    const mixed = encoded.replaceAll('%C3', '%c3');
    const form = encoded.replaceAll('%20', '+');
    const redact = createRedactor([secret]);
    expect(redact([secret, encoded, lower, mixed, form].join(' | ')))
      .toBe(Array<string>(5).fill(marker).join(' | '));
  });

  test('does not treat case variants of raw secrets as known values', () => {
    const redact = createRedactor(['FixtureCredential']);
    expect(redact('FixtureCredential fixturecredential'))
      .toBe(`${marker} fixturecredential`);
  });

  test('snapshots its input and handles duplicate values', () => {
    const values = ['fixture-credential', 'fixture-credential'];
    const redact = createRedactor(values);
    values.push('later-added-credential');
    expect(redact('fixture-credential later-added-credential'))
      .toBe(`${marker} later-added-credential`);
  });

  test.each(['sk-', 'sqp_', 'squ_', 'sqa_', 'ghp_', 'gho_', 'github_pat_'])
  ('redacts the complete %s token shape without known secrets', (prefix) => {
    const redact = createRedactor([]);
    expect(redact(`token=${prefix}fixture_Abc123-long; next`)).toBe(`token=${marker}; next`);
  });

  test.each(['Bearer', 'bearer', 'BEARER', 'bEaReR'])('redacts %s authorization', (scheme) => {
    const redact = createRedactor([]);
    expect(redact(`Authorization: ${scheme} fixture.jwt_part+/=\nnext`))
      .toBe(`Authorization: ${marker}\nnext`);
    expect(redact(`${scheme}\tfixture-token`)).toBe(marker);
  });

  test.each([
    'https://user:password@example.test/path',
    'http://user:password@localhost:9000/path',
    'postgresql://user:pa:ss@example.test/database',
    'https://user%40name:pass%3Aword@example.test',
    'https://user:@example.test',
  ])('redacts URL credentials in %s', (url) => {
    const redact = createRedactor([]);
    const schemeEnd = url.indexOf('://') + 3;
    const hostStart = url.lastIndexOf('@');
    expect(redact(url)).toBe(`${url.slice(0, schemeEnd)}${marker}${url.slice(hostStart)}`);
  });

  test('keeps a credential-free URL and a non-URL user/password string', () => {
    const redact = createRedactor([]);
    const text = 'https://example.test/path?q=hello@world user:password@example.test';
    expect(redact(text)).toBe(text);
  });

  test('redacts an entire webhook URL, not only credential-like fragments', () => {
    const webhook = 'https://hooks.example.test/private/fixture-webhook';
    const redact = createRedactor([webhook]);
    expect(redact(`sent to ${webhook} and ${encodeURIComponent(webhook)}`))
      .toBe(`sent to ${marker} and ${marker}`);
  });

  test('merges known values and token shapes even when their boundaries differ', () => {
    const redact = createRedactor(['sk-fixture1234567890', 'sk-project1234567890.part-private', 'fixture-token']);
    expect(redact('sk-fixture1234567890-longer sk-project1234567890.part-private Bearer fixture-token'))
      .toBe(`${marker} ${marker} ${marker}`);
  });

  test('merges known values that overlap URL credentials', () => {
    const redact = createRedactor(['password@example']);
    expect(redact('https://user:password@example.test/path'))
      .toBe(`https://${marker}.test/path`);
  });

  test('never reprocesses replacement markers as secret values', () => {
    const redact = createRedactor(['redacted', 'fixture-credential']);
    expect(redact('fixture-credential sk-fixture1234567890')).toBe(`${marker} ${marker}`);
    expect(redact('fixture-credential')).toBe(marker);
  });

  test('keeps a short sk prefix literal but finds long tokens after escapes and colour codes', () => {
    const redact = createRedactor([]);
    expect(redact('sk-short')).toBe('sk-short');
    for (const prefix of [String.raw`\n`, '\u001b[31m', '%3D', '_']) {
      expect(redact(`${prefix}sk-1234567890123456`)).toBe(`${prefix}${marker}`);
      expect(redact(`${prefix}ghp_fixture`)).toBe(`${prefix}${marker}`);
    }
  });

  test('finds self-overlaps, touching ranges and JSON and form escapes', () => {
    expect(createRedactor(['abcabc'])('abcabcabc')).toBe(marker);
    const secret = 'a \"b\'c\\d\n!~()';
    const redact = createRedactor([secret]);
    expect(redact(JSON.stringify(secret).slice(1, -1))).toBe(marker);
    expect(redact(new URLSearchParams({ v: secret }).toString().slice(2))).toBe(marker);
    expect(createRedactor(['abcdef', 'ghijkl'])('abcdefghijkl')).toBe(marker);
  });

  test('redacts Basic credentials when either decoded field is a known secret', () => {
    const redact = createRedactor(['fixture-password', 'fixture-user']);
    for (const value of ['fixture-user:unknown', 'unknown:fixture-password']) {
      expect(redact(`Authorization: Basic ${Buffer.from(value).toString('base64')}`)).toBe(`Authorization: ${marker}`);
    }
    expect(redact('Basic dXNlcjpwYXNz')).toBe('Basic dXNlcjpwYXNz');
    expect(redact('Basic YWJjZGVm')).toBe('Basic YWJjZGVm');
  });

  test('handles malformed Unicode without throwing while retaining the original value', () => {
    const secret = 'fixture-\ud800-secret';
    expect(createRedactor([secret])(secret)).toBe(marker);
  });

  test('has no regex state leakage between repeated calls', () => {
    const redact = createRedactor(['fixture-credential']);
    for (let index = 0; index < 3; index += 1) {
      expect(redact('fixture-credential sk-fixture1234567890')).toBe(`${marker} ${marker}`);
      expect(redact('plain')).toBe('plain');
    }
  });

  test('handles a one-megabyte line containing known values and common shapes', () => {
    const redact = createRedactor(['fixture-credential']);
    const block = 'fixture-credential sk-fixture1234567890 https://user:pass@example.test | ';
    const count = Math.ceil(1024 * 1024 / block.length);
    expect(redact(block.repeat(count)))
      .toBe(`${marker} ${marker} https://${marker}@example.test | `.repeat(count));
  });

  test('handles one-megabyte near misses without unbounded credential backtracking', () => {
    const redact = createRedactor(['fixture-credential']);
    const nearMisses = [
      'a'.repeat(1024 * 1024),
      `https://${'a'.repeat(1024 * 1024)}:password`,
      `https://user:${'a'.repeat(1024 * 1024)}`,
      'a-'.repeat(512 * 1024),
    ];
    for (const text of nearMisses) expect(redact(text)).toBe(text);
  });
});
