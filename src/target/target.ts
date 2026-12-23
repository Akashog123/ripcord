import { readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { z } from 'zod';
import { sonarCloudHosts } from '../sonar/host.js';

const glob = z.string().min(1).refine(value => !value.includes('\\') && !value.startsWith('/')
  && !/^[A-Za-z]:/u.test(value) && !value.split(/[/{}(),|]/u).includes('..'), 'Glob must stay in the repository');
const pattern = z.string().min(1).refine(value => {
  try { return new RegExp(value, 'iu').source.length > 0; }
  catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
}, 'Invalid regular expression');
const patterns = z.array(pattern).default([]);
const args = z.array(z.string().min(1));
const schema = z.object({
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/u),
  cloneUrl: z.string().min(1).optional(),
  baseBranch: z.string().min(1).default('main'),
  source: z.array(glob).min(1),
  tests: z.array(glob).min(1),
  testFiles: z.array(glob).min(1),
  runTest: args.refine(values => values.join('\0').split('{file}').length === 2
    && values.join('\0').split('{reporter}').length === 2, 'Use {file} and {reporter} once each')
    .refine(values => values.some(value => /^--test-timeout=[1-9]\d*$/u.test(value)), 'Tests need a timeout')
    .refine(values => !values.some(value => value.split('=')[0] === '--test-force-exit'), 'it drops tests without a word'),
  checks: z.array(z.object({ name: z.string().min(1), args }).strict()).default([]),
  install: args.default(['ci']),
  skipTitles: patterns,
  skipFiles: z.array(glob).default([]),
  flaw: z.array(pattern).default(['GHSA-[\\w-]+', 'CVE-\\d{4}-\\d+', 'Merge commit from fork']),
  releasesFrom: z.url().optional(),
  advisoriesFrom: z.string().regex(/^[\w.-]+\/[\w.-]+$/u).optional(),
  days: z.number().positive().default(30),
  limit: z.number().int().positive().default(100),
  sonarProject: z.string().min(1),
  sonarHost: z.enum(sonarCloudHosts).optional(),
}).strict().transform(value => ({ ...value, cloneUrl: value.cloneUrl ?? `https://github.com/${value.repo}.git` }));

export type Target = z.infer<typeof schema>;

export function parseTarget(value: unknown): Target {
  return schema.parse(value);
}

export function loadTarget(file: string): Target {
  return parseTarget(JSON.parse(readFileSync(file, 'utf8')) as unknown);
}

export function matches(file: string, globs: readonly string[]): boolean {
  return globs.some(pattern => matchesGlob(file, pattern));
}

export interface FileRoles { source: string[]; tests: string[]; other: string[] }

export function fileRoles(files: readonly string[], target: Pick<Target, 'source' | 'tests'>): FileRoles {
  const result: FileRoles = { source: [], tests: [], other: [] };
  for (const file of [...new Set(files)].sort((a, b) => a.localeCompare(b))) {
    if (matches(file, target.tests)) result.tests.push(file);
    else if (matches(file, target.source)) result.source.push(file);
    else result.other.push(file);
  }
  return result;
}
