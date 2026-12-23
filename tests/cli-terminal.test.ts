import { expect, it } from 'vitest';
import { outputRedactor, terminalText } from '../src/cli/terminal.js';

it('preserves packages, decorators, code and titles outside program diagnostics', () => {
  const text = '@fastify/error @Inject() name@host.tld const email = "name@host.tld";';
  expect(outputRedactor({})(text)).toBe(text);
  expect(outputRedactor({}, true)('@fastify/error @Inject() signed in as name@host.tld'))
    .toBe('@fastify/error @Inject() signed in as [email]');
});
it('redacts configured secrets in both modes and escapes terminal controls', () => {
  for (const mode of [false, true]) expect(outputRedactor({ GH_TOKEN: 'private-token' }, mode)('private-token @scope/name')).toBe('[redacted] @scope/name');
  expect(terminalText('title\r\n\u001b[31m')).toBe('title\\u000d\\u000a\\u001b[31m');
});
