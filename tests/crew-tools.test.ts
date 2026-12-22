import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { scriptedModel } from '@future-agi/omega-core/testing';
import type { ToolCall } from '@future-agi/omega-core';
import { readOnlyTools, requirePath } from '../src/crew/tools.js';
import { brief, crewWith, fakeGit, free, inspectionInput, planInput } from './fixtures/crew-data.js';
import { GitError, GitOutputLimitError } from '../src/git/git.js';
import { commit, repository, temporary } from './helpers.js';

describe('Read-only review tools', () => {
  it('answers a broad search limit without failing the inspection and allows a narrower search', async () => {
    const limit = new GitOutputLimitError('grep', 'output limit', 0);
    const git = { ...fakeGit, run(args: readonly string[]) {
      return args.includes('a') ? Promise.reject(limit) : Promise.resolve('tracked.txt:1:later fix');
    } };
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      { toolCalls: [{ id: 'broad', name: 'find_text', arguments: { commit: inspectionInput.base, text: 'a' } }] },
      { toolCalls: [{ id: 'narrow', name: 'find_text', arguments: { commit: inspectionInput.base, text: 'later fix' } }] },
      JSON.stringify({ verdict: 'no_objection' }),
    ] });
    expect((await (await crewWith(provider, git)).inspectUndo(inspectionInput)).verdict).toBe('no_objection');
    const broad = JSON.stringify(provider.requests[1]?.messages.filter(message => message.role === 'tool'));
    expect(broad).toContain('too many matches, use a longer text');
    expect(broad).toContain('REPOSITORY_DATA_BEGIN_');
    expect(broad).not.toContain('Error:');
    expect(JSON.stringify(provider.requests[2]?.messages)).toContain('tracked.txt:1:later fix');
    expect(provider.calls).toBe(3);
  });

  it.each(['read_file', 'show_commit', 'find_text'])('still fails the inspection for non-search-limit errors from %s', async name => {
    const failure = name === 'find_text' ? new GitError('grep', 'corrupt object', 128) : new GitOutputLimitError('read', 'output limit', 0);
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      { toolCalls: [{ id: 'read', name, arguments: { commit: inspectionInput.base,
        ...(name === 'read_file' ? { path: 'tracked.txt' } : {}), ...(name === 'find_text' ? { text: 'needle' } : {}) } }] },
      JSON.stringify({ verdict: 'no_objection' }),
    ] });
    const git = { ...fakeGit, run: () => Promise.reject(failure) };
    await expect((await crewWith(provider, git)).inspectUndo(inspectionInput)).rejects.toBe(failure);
  });
  it('reads only pinned repository content, bounds output and treats option-like paths as paths', async () => {
    const root = await temporary();
    const path = join(root, 'repo');
    const { git } = await repository(path);
    await writeFile(join(path, '--option.txt'), 'needle\n'.repeat(500));
    const sha = await commit(git, 'Tool fixture');
    const provider = scriptedModel({ id: 'test', ...free, turns: [
      { toolCalls: [
        { id: 'read', name: 'read_file', arguments: { commit: sha, path: '--option.txt', startLine: 2, endLine: 3 } },
        { id: 'show', name: 'show_commit', arguments: { commit: sha } },
        { id: 'find', name: 'find_text', arguments: { commit: sha, text: 'needle', path: '--option.txt' } },
      ] }, JSON.stringify(brief),
    ] });
    const input = { ...planInput, base: sha, change: { ...planInput.change, commit: sha, parent: sha } };
    let searchArgs: readonly string[] = [];
    const reviewGit = { ...git, run: (args: readonly string[], options?: Parameters<typeof git.run>[1]) => {
      if (args.includes('grep')) searchArgs = args;
      return git.run(args, options);
    } };
    await (await crewWith(provider, reviewGit)).planUndo(input);
    expect(searchArgs).toContain('--max-count=60');
    const messages = provider.requests[1]?.messages.filter(message => message.role === 'tool') ?? [];
    expect(messages).toHaveLength(3);
    expect(JSON.stringify(messages[0]?.content)).toContain('2: needle');
    expect(JSON.stringify(messages[0]?.content)).not.toContain('4: needle');
    expect(JSON.stringify(messages[1]?.content)).toContain('lines omitted');
    expect(JSON.stringify(messages[2]?.content)).toContain(':60:needle');
    expect(JSON.stringify(messages[2]?.content)).not.toContain(':61:needle');
    for (const message of messages) {
      expect(JSON.stringify(message.content)).toContain('REPOSITORY_DATA_BEGIN_');
      expect(JSON.stringify(message.content)).toContain('REPOSITORY_DATA_END_');
    }
  });

  it('answers with errors for unsafe commits, paths and ranges without running Git', async () => {
    let calls = 0;
    const sha = planInput.base;
    const invalid: ToolCall[] = [
      { id: '1', name: 'read_file', arguments: { commit: '--output=stolen', path: 'tracked.txt' } },
      { id: '2', name: 'read_file', arguments: { commit: sha, path: '../outside' } },
      { id: '3', name: 'read_file', arguments: { commit: sha, path: 'C:/outside' } },
      { id: '4', name: 'read_file', arguments: { commit: sha, path: '.git/config' } },
      { id: '5', name: 'read_file', arguments: { commit: sha, path: 'tracked.txt', endLine: 401 } },
      { id: '6', name: 'read_file', arguments: { commit: sha, path: 'tracked.txt', startLine: 0 } },
      { id: '7', name: 'show_commit', arguments: { commit: 'f'.repeat(40) } },
      { id: '8', name: 'find_text', arguments: { commit: sha, text: '' } },
    ];
    const provider = scriptedModel({ id: 'test', ...free, turns: [{ toolCalls: invalid }, JSON.stringify(brief)] });
    await (await crewWith(provider, { ...fakeGit, run() { calls += 1; return Promise.resolve(''); } })).planUndo(planInput);
    expect(calls).toBe(0);
    const messages = provider.requests[1]?.messages.filter(message => message.role === 'tool') ?? [];
    expect(messages).toHaveLength(invalid.length);
    expect(messages.every(message => JSON.stringify(message.content).includes('Error:'))).toBe(true);
  });

  it('executes no more than 12 tool calls per run', async () => {
    let calls = 0;
    const provider = scriptedModel({ id: 'test', ...free, turns: [{ toolCalls: Array.from({ length: 13 }, (_, index) => ({
      id: String(index), name: 'show_commit', arguments: { commit: planInput.base },
    })) }, JSON.stringify(brief)] });
    await (await crewWith(provider, { ...fakeGit, run() { calls += 1; return Promise.resolve('commit text'); } })).planUndo(planInput);
    expect(calls).toBe(12);
    expect(provider.calls).toBe(2);
  });

  it('offers only read-only non-mutating tools and refuses cross-platform traversal', () => {
    expect(readOnlyTools(fakeGit, []).every(tool => tool.annotations?.readOnly && tool.mutating === false)).toBe(true);
    expect(requirePath('./tracked.txt')).toBe('tracked.txt');
    for (const path of ['./../outside', '../outside', '/absolute', 'C:\\outside', '\\\\server\\share', 'a/../b', 'a\\b', 'a/.git/config']) {
      expect(() => requirePath(path)).toThrow();
    }
  });
});
