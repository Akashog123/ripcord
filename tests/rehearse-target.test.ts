import { expect, test } from 'vitest';
import { fileRoles, parseTarget } from '../src/target/target.js';
import { targetInput } from './fixtures/repo.js';
import { resolveSonarHost } from '../src/sonar/host.js';
import { loadConfig } from '../src/config.js';

test.each(['https://sonarcloud.io', 'https://sonarqube.us', 'https://sonarqube.au'])
('accepts the exact SonarQube Cloud region %s', sonarHost => {
  const target = parseTarget({ ...targetInput, sonarHost });
  expect(target.sonarHost).toBe(sonarHost);
  expect(resolveSonarHost(loadConfig({}, '.').sonarHostUrl, target.sonarHost)).toBe(sonarHost);
  expect(resolveSonarHost(loadConfig({ SONAR_HOST_URL: 'http://localhost:9000' }, '.').sonarHostUrl,
    target.sonarHost)).toBe('http://localhost:9000');
});

test.each(['https://sonarqube.us.evil.invalid', 'https://evil.invalid', 'http:' + '//sonarqube.us',
  'https://sonarqube.us/', 'https://sonarqube.us:443', 'https://user@sonarqube.us', 'https://sonarqube.au/path', '', null])
('refuses a non-allowlisted target Sonar address %s', sonarHost => {
  expect(() => parseTarget({ ...targetInput, sonarHost })).toThrow();
});

test('defaults to the original region only when both settings are absent', () => {
  expect(resolveSonarHost(loadConfig({}, '.').sonarHostUrl, parseTarget(targetInput).sonarHost)).toBe('https://sonarcloud.io');
});

test('File roles give tests precedence over source and keep other files separate', () => {
  expect(fileRoles(['README.md', 'src/a.mjs', 'src/test.mjs', 'src/a.mjs'],
    { source: ['src/**'], tests: ['**/*test*'] })).toEqual({
    source: ['src/a.mjs'], tests: ['src/test.mjs'], other: ['README.md'],
  });
});

test('Paths that leave the repository are refused', () => {
  for (const path of ['../outside', '/outside', 'C:/outside', 'src/../../outside', 'src\\outside', '{src,../outside}/**']) {
    expect(() => parseTarget({ ...targetInput, source: [path] }), path).toThrow();
  }
});

test('accepts an upstream advisory repository while keeping it optional', () => {
  expect(parseTarget({ ...targetInput, advisoriesFrom: 'fastify/fastify' }).advisoriesFrom).toBe('fastify/fastify');
  const target = parseTarget(targetInput);
  expect(target.advisoriesFrom ?? target.repo).toBe(target.repo);
});

test.each(['https://github.com/fastify/fastify', 'fastify', 'fastify/fastify/extra', '', null])
('refuses a non-owner/name advisory source %s', advisoriesFrom => {
  expect(() => parseTarget({ ...targetInput, advisoriesFrom })).toThrow();
});

test('Unknown target keys are refused instead of silently ignored', () => {
  expect(() => parseTarget({ ...targetInput, testFile: ['test/*.mjs'] })).toThrow();
});

test('Unknown check keys are refused instead of silently ignored', () => {
  expect(() => parseTarget({ ...targetInput, checks: [{ name: 'lint', args: ['lint.mjs'], arg: 'typo' }] })).toThrow();
});

test('The force exit flag is refused because it can drop tests', () => {
  for (const flag of ['--test-force-exit', '--test-force-exit=true']) {
    expect(() => parseTarget({ ...targetInput, runTest: [...targetInput.runTest, flag] })).toThrow();
  }
});

test('A test command needs exactly one file and reporter placeholder', () => {
  expect(() => parseTarget({ ...targetInput, runTest: ['--test-timeout=8000', '{file}', '{file}', '{reporter}'] })).toThrow();
  expect(() => parseTarget({ ...targetInput, runTest: ['--test-timeout=8000', '{file}'] })).toThrow();
});

test('A test command needs a positive timeout', () => {
  expect(() => parseTarget({ ...targetInput, runTest: ['{file}', '{reporter}'] })).toThrow();
  expect(() => parseTarget({ ...targetInput, runTest: ['--test-timeout=0', '{file}', '{reporter}'] })).toThrow();
});
