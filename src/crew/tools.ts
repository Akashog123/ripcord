import { posix, win32 } from 'node:path';
import { tool } from '@future-agi/omega-sdk';
import type { JsonObject } from '@future-agi/omega-core';
import { GitOutputLimitError, requireCommit, type Git } from '../git/git.js';
import { throwIfStopped } from './run.js';
import { cutLines, quote } from './prompts.js';

export function requirePath(value: unknown): string {
  if (typeof value === 'string' && value.startsWith('./')) value = value.slice(2);
  if (typeof value !== 'string' || !value || value.includes('\0') || value.includes('\\')
    || posix.isAbsolute(value) || win32.isAbsolute(value)
    || value.split('/').some(part => ['', '.', '..', '.git'].includes(part.toLowerCase()))) {
    throw new Error('Expected a relative repository file');
  }
  return value;
}

function numberIn(value: unknown, fallback: number, minimum: number, maximum: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error('Invalid line range');
  }
  return value;
}

export class MissingRepositoryFile extends Error {}

export function isGitOutputLimit(error: unknown): boolean { return error instanceof GitOutputLimitError; }

export async function fileAt(git: Git, commit: string, path: string): Promise<string> {
  requireCommit(commit);
  path = requirePath(path);
  const entry = await git.run(['--literal-pathspecs', 'ls-tree', '-z', commit, '--', path]);
  if (!/^100(?:644|755) blob [a-f\d]+\t/u.test(entry) || entry.split('\0').filter(Boolean).length !== 1) {
    throw new MissingRepositoryFile('Not a regular repository file');
  }
  const object = entry.slice(entry.indexOf('blob ') + 5, entry.indexOf('\t'));
  return git.run(['cat-file', 'blob', object]);
}

export function readOnlyTools(git: Git, commits: readonly string[]) {
  let calls = 0;
  function checkedCommit(input: JsonObject): string {
    const commit = input.commit;
    if (typeof commit !== 'string') throw new Error('Expected a full commit id');
    requireCommit(commit);
    if (!commits.includes(commit)) throw new Error('Commit is outside this review');
    return commit;
  }
  function define(name: string, description: string, inputSchema: JsonObject, run: (input: JsonObject) => Promise<string>) {
    return tool({ name, description, inputSchema,
      annotations: { readOnly: true, destructive: false }, mutating: false,
      async execute(input) {
        throwIfStopped();
        calls += 1;
        if (calls > 12) return 'Error: tool call limit is 12';
        try { return quote(await run(input)); }
        catch (error) {
          if (name === 'find_text' && isGitOutputLimit(error)) return quote('too many matches, use a longer text');
          return 'Error: invalid input or repository content unavailable';
        }
      },
    });
  }
  return [
    define('read_file', 'Read a regular file at a review commit, at most 400 lines.', {
      type: 'object', properties: { commit: { type: 'string' }, path: { type: 'string' },
        startLine: { type: 'integer' }, endLine: { type: 'integer' } }, required: ['commit', 'path'], additionalProperties: false,
    }, async input => {
      const commit = checkedCommit(input);
      const path = requirePath(input.path);
      const start = numberIn(input.startLine, 1, 1, Number.MAX_SAFE_INTEGER);
      const end = numberIn(input.endLine, start + 399, start, start + 399);
      const lines = (await fileAt(git, commit, path)).split('\n');
      return cutLines(lines.slice(start - 1, end).map((line, i) => `${String(start + i)}: ${line}`).join('\n'));
    }),
    define('show_commit', 'Read a review commit and its patch, at most 400 lines.', {
      type: 'object', properties: { commit: { type: 'string' } }, required: ['commit'], additionalProperties: false,
    }, async input => cutLines(await git.run(['show', '--no-ext-diff', '--no-textconv', '--format=fuller', checkedCommit(input), '--']), 60_000, 400)),
    define('find_text', 'Find literal text in regular repository files at a review commit, at most 60 hits.', {
      type: 'object', properties: { commit: { type: 'string' }, text: { type: 'string' }, path: { type: 'string' } },
      required: ['commit', 'text'], additionalProperties: false,
    }, async input => {
      const commit = checkedCommit(input);
      if (typeof input.text !== 'string' || !input.text.trim() || input.text.length > 8192 || input.text.includes('\0')) {
        throw new Error('Invalid search text');
      }
      const paths = input.path === undefined ? [] : [requirePath(input.path)];
      return cutLines(await git.run(['--literal-pathspecs', 'grep', '--max-count=60', '-n', '-I', '-F', '-e', input.text, commit, '--', ...paths],
        { allowExitCodes: [1] }), 60_000, 60);
    }),
  ];
}
