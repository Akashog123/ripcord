import { expect, it, vi } from 'vitest';
import { CREW_TASK_LIMITS, type JsonValue } from '@future-agi/omega-core';
import { functionModel, type ScriptedModel } from '@future-agi/omega-core/testing';
import { crewInputLimit } from '../src/crew/prompts.js';
import { advisory, advisoryDiff } from './fixtures/advisories.js';
import { change, crewWith, free } from './fixtures/crew-data.js';

type Input = { advisory: { description: string | string[] }; changes: { name: string; title?: string; files?: string[]; moreFiles?: number; diff?: string[] }[] };
function inputOf(request: ScriptedModel['requests'][number]): Input {
  const text = request.messages.map(message => typeof message.content === 'string' ? message.content : '').join('\n');
  const json = /REPOSITORY_DATA_BEGIN_[^\n]+\n([\s\S]*?)\nREPOSITORY_DATA_END_/u.exec(text)?.[1];
  if (!json) throw new Error('Missing quoted crew input');
  return JSON.parse(json) as Input;
}
function expectInputFits(input: Input): void {
  const data = JSON.stringify({ input });
  expect(data.length).toBeLessThan(Math.min(crewInputLimit, CREW_TASK_LIMITS.inputs));
  const pending = [JSON.parse(data) as JsonValue];
  let nodes = 0;
  while (pending.length) {
    const value = pending.pop();
    nodes++;
    if (typeof value === 'string') expect(value.length).toBeLessThanOrEqual(CREW_TASK_LIMITS.inputString);
    if (value !== null && typeof value === 'object') {
      const entries = Object.values(value);
      expect(entries.length).toBeLessThanOrEqual(CREW_TASK_LIMITS.entries);
      pending.push(...entries);
    }
  }
  expect(nodes).toBeLessThanOrEqual(CREW_TASK_LIMITS.nodes);
}

const quote = '+const url = validateUrl(request.url);';
const claim = (name: string) => ({ name, fixes: true, quote, why: 'Rejects malformed URLs.' });
const changes = () => Array.from({ length: 100 }, (_, index) => ({ ...change(index + 1),
  files: Array.from({ length: 60 }, (_, file) => `src/${String(file)}-${'long-name-'.repeat(12)}.js`) }));

it('limits reader titles and whole file names, reports omissions and leaves other inputs intact', async () => {
  const entry = { ...change(), title: 'x'.repeat(500), files: Array.from({ length: 80 }, (_, index) => `src/${String(index)}-${'name'.repeat(25)}.js`) };
  const ordinary = change(2);
  const readers: Input[] = [];
  const provider = functionModel({ id: 'test', ...free, respond: request => {
    const input = inputOf(request);
    expectInputFits(input);
    readers.push(input);
    return JSON.stringify({ names: [] });
  } });
  expect(await (await crewWith(provider)).matchAdvisory(advisory(), [entry, ordinary], vi.fn())).toEqual({ matches: [], unchecked: [] });
  const submitted = readers[0]?.changes[0];
  const files = submitted?.files ?? [];
  expect(submitted?.title).toBe(entry.title.slice(0, 300));
  expect(files.length).toBeGreaterThan(0);
  expect(files.reduce((size, file) => size + file.length, 0)).toBeLessThanOrEqual(3000);
  expect(files).toEqual(entry.files.slice(0, files.length));
  expect(submitted?.moreFiles).toBe(entry.files.length - files.length);
  expect(readers[0]?.changes[1]).not.toHaveProperty('moreFiles');
  expect(entry.title).toHaveLength(500);
  expect(entry.files).toHaveLength(80);
});

it('ignores reader names belonging to a different batch', async () => {
  const entries = changes();
  const last = entries.at(-1)?.name ?? '';
  let readers = 0;
  const provider = functionModel({ id: 'test', ...free, respond: request => {
    if (request.agent.id !== 'advisory-reader') return JSON.stringify({ changes: [claim(last)] });
    readers++;
    const input = inputOf(request);
    return JSON.stringify({ names: input.changes.some(entry => entry.name === last) ? [] : [last] });
  } });
  const read = vi.fn(() => Promise.resolve(advisoryDiff));
  expect(await (await crewWith(provider)).matchAdvisory(advisory(), entries, read)).toEqual({ matches: [], unchecked: [] });
  expect(readers).toBeGreaterThan(1);
  expect(read).not.toHaveBeenCalled();
});

it('ignores checker answers about names belonging to another group', async () => {
  const entries = Array.from({ length: 4 }, (_, index) => change(index + 1));
  const diff = advisoryDiff + '+' + '"'.repeat(12_000 - advisoryDiff.length - 2) + '\n';
  let groups = 0;
  const provider = functionModel({ id: 'test', ...free, respond: request => {
    if (request.agent.id === 'advisory-reader') return JSON.stringify({ names: entries.map(entry => entry.name) });
    const input = inputOf(request);
    groups++;
    const other = entries.find(entry => !input.changes.some(asked => asked.name === entry.name));
    if (!other) throw new Error('Expected multiple checker groups');
    return JSON.stringify({ changes: [{ ...claim(other.name), fixes: false }, ...input.changes.map(entry => claim(entry.name))] });
  } });
  expect(await (await crewWith(provider)).matchAdvisory(advisory(), entries, () => Promise.resolve(diff))).toEqual({
    matches: entries.map(entry => ({ name: entry.name, quote, why: claim(entry.name).why })), unchecked: [],
  });
  expect(groups).toBeGreaterThan(1);
});

it('batches all 100 changes below the shared JSON limit and finds a fix in the last batch', async () => {
  const entries = changes();
  const last = entries.at(-1)?.name ?? '';
  const readers: Input[] = [];
  const provider = functionModel({ id: 'test', ...free, respond: request => {
    const input = inputOf(request);
    if (request.agent.id === 'advisory-reader') {
      readers.push(input);
      return JSON.stringify({ names: input.changes.some(entry => entry.name === last) ? [last] : [] });
    }
    return JSON.stringify({ changes: [claim(last)] });
  } });
  const read = vi.fn(() => Promise.resolve(advisoryDiff));
  const result = await (await crewWith(provider)).matchAdvisory(advisory(1, { description: '😀'.repeat(6000) }), entries, read);
  expect(readers.length).toBeGreaterThan(1);
  expect(readers.every(input => JSON.stringify(input).length < crewInputLimit)).toBe(true);
  expect(readers.flatMap(input => input.changes.map(entry => entry.name))).toEqual(entries.map(entry => entry.name));
  expect(result).toEqual({ matches: [{ name: last, quote, why: claim(last).why }], unchecked: [] });
  expect(read).toHaveBeenCalledExactlyOnceWith(last);
});

it('batches 150 changes with short file names below the value limit as well as the character limit', async () => {
  const entries = Array.from({ length: 150 }, (_, index) => ({ ...change(index + 1), files: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z', '0', '1', '2', '3'] }));
  const published = advisory();
  expect(JSON.stringify({ input: { advisory: published, changes: entries } }).length).toBeLessThan(crewInputLimit);
  expect(entries.reduce((total, entry) => total + entry.files.length, 0)).toBeGreaterThan(CREW_TASK_LIMITS.nodes);
  const readers: Input[] = [];
  const provider = functionModel({ id: 'test', ...free, respond: request => {
    const input = inputOf(request);
    expectInputFits(input);
    readers.push(input);
    return JSON.stringify({ names: [] });
  } });
  const read = vi.fn();
  expect(await (await crewWith(provider)).matchAdvisory(published, entries, read)).toEqual({ matches: [], unchecked: [] });
  expect(readers.length).toBeGreaterThan(1);
  expect(readers.flatMap(input => input.changes.map(entry => entry.name))).toEqual(entries.map(entry => entry.name));
  expect(read).not.toHaveBeenCalled();
});

it('cuts more than 1024 short file names without losing the change or mutating its files', async () => {
  const entry = { ...change(), files: Array.from({ length: CREW_TASK_LIMITS.entries + 1 }, () => 'a') };
  const readers: Input[] = [];
  const provider = functionModel({ id: 'test', ...free, respond: request => {
    const input = inputOf(request);
    expectInputFits(input);
    if (request.agent.id === 'advisory-reader') {
      readers.push(input);
      return JSON.stringify({ names: [entry.name] });
    }
    return JSON.stringify({ changes: [claim(entry.name)] });
  } });
  const read = vi.fn(() => Promise.resolve(advisoryDiff));
  expect(await (await crewWith(provider)).matchAdvisory(advisory(), [entry], read)).toEqual({
    matches: [{ name: entry.name, quote, why: claim(entry.name).why }], unchecked: [],
  });
  expect(readers).toHaveLength(1);
  expect(readers[0]?.changes.map(change => change.name)).toEqual([entry.name]);
  expect(readers[0]?.changes[0]?.files?.length).toBeGreaterThan(0);
  expect(readers[0]?.changes[0]?.files?.length).toBeLessThanOrEqual(CREW_TASK_LIMITS.entries);
  expect(entry.files).toHaveLength(CREW_TASK_LIMITS.entries + 1);
  expect(read).toHaveBeenCalledExactlyOnceWith(entry.name);
});

it.each(['"', '\t'])('groups four diffs full of %j by encoded size and retains every answer', async character => {
  const entries = Array.from({ length: 4 }, (_, index) => change(index + 1));
  const diff = advisoryDiff + '+' + character.repeat(12_000 - advisoryDiff.length - 2) + '\n';
  const checkers: Input[] = [];
  const provider = functionModel({ id: 'test', ...free, respond: request => {
    const input = inputOf(request);
    expectInputFits(input);
    if (request.agent.id === 'advisory-reader') return JSON.stringify({ names: entries.map(entry => entry.name) });
    checkers.push(input);
    expect(input.changes.length).toBeLessThanOrEqual(4);
    expect(input.changes.every(entry => entry.diff?.join('') === diff)).toBe(true);
    return JSON.stringify({ changes: input.changes.map(entry => claim(entry.name)) });
  } });
  const read = vi.fn(() => Promise.resolve(diff));
  expect(await (await crewWith(provider)).matchAdvisory(advisory(), entries, read)).toEqual({
    matches: entries.map(entry => ({ name: entry.name, quote, why: claim(entry.name).why })), unchecked: [],
  });
  expect(checkers.length).toBeGreaterThan(1);
  expect(checkers.flatMap(input => input.changes.map(entry => entry.name))).toEqual(entries.map(entry => entry.name));
  expect(read.mock.calls).toHaveLength(entries.length);
});

it.each([8192, 8193, 12_000])('preserves a %i-code-unit advisory description within each input string limit for both agents', async length => {
  const description = '😀'.repeat(length / 2) + 'x'.repeat(length % 2);
  const entry = change();
  const agents: string[] = [];
  const provider = functionModel({ id: 'test', ...free, respond: request => {
    const input = inputOf(request);
    const submitted = input.advisory.description;
    const parts = typeof submitted === 'string' ? [submitted] : submitted;
    expect(parts.join('')).toBe(description);
    expect(parts.every(part => part.length <= 8192)).toBe(true);
    expect(typeof submitted).toBe(length <= 8192 ? 'string' : 'object');
    agents.push(request.agent.id);
    return JSON.stringify(request.agent.id === 'advisory-reader' ? { names: [entry.name] } : { changes: [claim(entry.name)] });
  } });
  const result = await (await crewWith(provider)).matchAdvisory(advisory(1, { description }), [entry], () => Promise.resolve(advisoryDiff));
  expect(result).toEqual({ matches: [{ name: entry.name, quote, why: claim(entry.name).why }], unchecked: [] });
  expect(agents).toEqual(['advisory-reader', 'advisory-checker']);
});

it('cuts an oversized file list without losing the change or mutating its files', async () => {
  const entry = { ...change(), files: ['src/' + 'x'.repeat(60_000) + '.js', 'src/normal.js'] };
  const provider = functionModel({ id: 'test', ...free, respond: request => {
    const input = inputOf(request);
    expect(JSON.stringify(input).length).toBeLessThan(crewInputLimit);
    expect(input.changes.map(item => item.name)).toEqual([entry.name]);
    return JSON.stringify({ names: [] });
  } });
  expect(await (await crewWith(provider)).matchAdvisory(advisory(), [entry], vi.fn())).toEqual({ matches: [], unchecked: [] });
  expect(provider.calls).toBe(1);
  expect(entry.files).toHaveLength(2);
  expect(entry.files[0]?.length).toBeGreaterThan(60_000);
});

it('joins reader names once, filters unknown names and checks at most four at a time without losing unanswered names', async () => {
  const entries = changes();
  const first = entries[0]?.name ?? '';
  const readers: Input[] = [], checkers: Input[] = [];
  const provider = functionModel({ id: 'test', ...free, respond: request => {
    const input = inputOf(request);
    if (request.agent.id === 'advisory-reader') {
      readers.push(input);
      return JSON.stringify({ names: [first, 'c-unknown', ...input.changes.slice(-2).map(entry => entry.name)] });
    }
    checkers.push(input);
    return JSON.stringify({ changes: input.changes.filter(entry => entry.name !== first).map(entry => claim(entry.name)) });
  } });
  const read = vi.fn<(name: string) => Promise<string>>(() => Promise.resolve(advisoryDiff + '+padding\n'.repeat(2000)));
  const result = await (await crewWith(provider)).matchAdvisory(advisory(), entries, read);
  const selected = [...new Set([first, ...readers.flatMap(input => input.changes.slice(-2).map(entry => entry.name))])];
  expect(readers.length).toBeGreaterThan(1);
  expect(read.mock.calls.map(([name]) => name)).toEqual(selected);
  expect(checkers.every(input => input.changes.length <= 4)).toBe(true);
  expect(checkers.at(-1)?.changes.map(entry => entry.name)).toEqual([first]);
  expect(result.matches.map(entry => entry.name)).toEqual(selected.filter(name => name !== first));
  expect(result.unchecked).toEqual([`the checker gave no answer about ${first}`]);
});
