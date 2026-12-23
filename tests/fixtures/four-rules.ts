import { join } from 'node:path';
import { checkTests } from '../../src/rehearse/own-tests.js';
import { baselineOf } from '../../src/rehearse/baseline.js';
import { runWitness } from '../../src/rehearse/witness.js';
import { oldTest, source, target, withRepo, type Updates } from './repo.js';
import { file, record } from './results.js';

interface Versions { parent: string | null; changed: string; today: string; candidate: string | null }
export interface GuardCase extends Versions {
  name: string; accepted: boolean; second?: Versions; newFile?: boolean;
}
const block = (rows: string): string => `test('value', () => {\n${rows}});\n`;
const keep = '  keep();\n';
const own = '  own();\n';
const later = '  later();\n';
const first = "test('first', () => assert.equal(1, 1));\n";
const second = "test('second', () => assert.equal(2, 2));\n";
export const neighbouring: GuardCase = { name: 'A neighbouring one-line test must return despite a later edit', accepted: false,
  parent: first + second, changed: first.replace('1, 1', '1, 0') + second.replace('2, 2', '2, 0'),
  today: first.replace('1, 1', '1, 0') + second.replace('2, 2', '2, 3'), candidate: second.replace('2, 2', '2, 3') };

const controls = [
  ['client callback', '  client.once(\'error\', () => {\n', '  });\n', ''],
  ['same-text second condition', '  if (off) {\n', '  }\n', '  if (off) {\n    earlier();\n  }\n'],
  ['comment', '  /*\n', '  */\n', ''],
] as const;
export const depthCases: GuardCase[] = controls.flatMap(([name, open, close, prefix]) => {
  const inside = name === 'comment' ? '  hidden();\n' : '';
  const versions = { parent: block(prefix + open + inside + close + keep), changed: block(prefix + own + keep),
    today: block(prefix + own + later + keep) };
  return [
    { ...versions, name: `A restored ${name} cannot enclose a later assertion`, accepted: false,
      candidate: block(prefix + open + inside + later + close + keep) },
    { ...versions, name: `A restored ${name} above a later assertion is allowed`, accepted: true,
      candidate: block(prefix + open + inside + close + later + keep) },
  ];
});

const assertions = ['  assert.equal(a, 1);\n', '  assert.equal(b, 1);\n', '  assert.equal(c, 1);\n'];
const rewritten = assertions.map(row => row.replace(', 1', ', 2'));
const third = '  assert.equal(c, 3);\n';
const anchors = Array.from({ length: 8 }, (_, i) => `  anchor${String(i)}();\n`).join('');
const quota = { parent: block(assertions.join('')), changed: block(rewritten.join('')),
  today: block(rewritten.slice(0, 2).join('') + third) };
const deletion = { parent: block('  old();\n' + keep), changed: block(keep), today: block(later) };
export const completenessCases: GuardCase[] = [
  neighbouring,
  { name: 'Partial quotas allocate different texts across neighbouring hunks', accepted: true,
    parent: block('  oldA();\n  oldB();\n' + anchors + '  oldA();\n'),
    changed: block('  ownA();\n  ownB();\n' + anchors + '  ownC();\n'),
    today: block('  ownA();\n' + later + anchors + '  ownC();\n'),
    candidate: block('  oldB();\n' + later + anchors + '  oldA();\n') },
  { name: 'Two hunks cannot use the same restored assertion copy', accepted: false,
    parent: block('  old();\n' + anchors + '  old();\n'),
    changed: block('  ownFirst();\n' + anchors + '  ownSecond();\n'),
    today: block('  ownFirst();\n' + anchors + '  ownSecond();\n' + later),
    candidate: block('  old();\n' + anchors + later) },
  { ...neighbouring, name: 'The first neighbouring one-line test can be put back', accepted: true,
    candidate: first + second.replace('2, 2', '2, 3') },
  { ...quota, name: 'A partially surviving hunk still requires two of three rows', accepted: false, candidate: block(third) },
  { ...quota, name: 'Two older rows and the later third row satisfy the hunk', accepted: true,
    candidate: block(assertions.slice(0, 2).join('') + third) },
  { ...deletion, name: 'An edited neighbour does not excuse a deletion-only hunk', accepted: false, candidate: deletion.today },
  { ...deletion, name: 'A deletion-only hunk can be restored next to an edited neighbour', accepted: true,
    candidate: block('  old();\n' + later) },
  { name: 'An untouched conflict in a second test file is still checked', accepted: false,
    parent: block(keep), changed: block(keep + own), today: block(keep + own), candidate: block(keep),
    second: { ...deletion, candidate: deletion.today } },
];

const payload = '  t.assert.ok(payload);\n';
const removedPayload = block(own + anchors + keep);
const laterPayload = "test('later payload', () => {\n" + payload + '});\n';
export const ownershipCases: GuardCase[] = [
  { name: 'An introduced test can disappear with a later assertion', accepted: true,
    parent: '', changed: block(own), today: block(own + later), candidate: '' },
  { name: 'A retained introduced test cannot lose a later assertion', accepted: false,
    parent: '', changed: block(own), today: block(own + later), candidate: block(own) },
  { name: 'A later rewrite of an introduced one-line test remains removable', accepted: true,
    parent: '', changed: "test('new', () => own());\n", today: "test('new', () => later());\n", candidate: '' },
  { name: 'A renamed test with meaningful parent origins cannot discard later work', accepted: false,
    parent: block(keep), changed: block(keep + own).replace("'value'", "'renamed'"),
    today: block(keep + own + later).replace("'value'", "'renamed'"), candidate: block(keep) },
  { name: 'A same-text assertion in another later test cannot pay for an older removal', accepted: false,
    parent: block(payload + anchors + keep), changed: removedPayload,
    today: removedPayload + laterPayload, candidate: block(anchors + keep) + laterPayload },
  { name: 'A later assertion restored between its parent neighbours counts as back', accepted: true,
    parent: block(payload + anchors + keep), changed: removedPayload,
    today: block(own + payload + anchors + keep + later), candidate: block(payload + anchors + keep + later) },
  { name: 'A later restoration cannot pay the quota of a different hunk', accepted: false,
    parent: block(payload + '  oldB();\n' + anchors + payload),
    changed: block(own + '  ownB();\n' + anchors + '  ownC();\n'),
    today: block(own + payload + '  laterB();\n' + anchors + '  ownC();\n'),
    candidate: block(payload + '  oldB();\n  laterB();\n' + anchors) },
  { name: 'A removed introduced test does not reserve a foreign assertion copy', accepted: true,
    parent: block(payload + anchors + keep),
    changed: removedPayload + block('  temporary();\n').replace("'value'", "'new'"),
    today: removedPayload + block(payload).replace("'value'", "'new'"), candidate: block(payload + anchors + keep) },
  { name: 'One later restored copy cannot pay for two removed assertions', accepted: false,
    parent: block(payload + payload + anchors + keep), changed: removedPayload,
    today: block(own + payload + anchors + keep + later), candidate: block(payload + anchors + keep + later) },
];

export const wrapperCases: GuardCase[] = [
  { name: 'Undoing a describe wrapper permits the original shallower depths', accepted: true,
    parent: block(keep), changed: `describe('added', () => {\n${block(keep + own)}});\n`,
    today: `describe('added', () => {\n${block(keep + later)}});\n`, candidate: block(keep + later) },
  { name: 'Undoing an if wrapper permits the original shallower depths', accepted: true,
    parent: block(keep), changed: block('  if (enabled) {\n' + keep + own + '  }\n'),
    today: block('  if (enabled) {\n' + keep + later + '  }\n'), candidate: block(keep + later) },
  { name: 'Undoing a deeper object permits the exact parent-origin text', accepted: true,
    parent: block('  const data = {\n    value: 1\n  };\n' + keep),
    changed: block('  const data = {\n    nested: {\n      value: 1\n    }\n  };\n' + keep + own),
    today: block('  const data = {\n    nested: {\n      value: 1\n    }\n  };\n' + keep + later),
    candidate: block('  const data = {\n    value: 1\n  };\n' + keep + later) },
];

const list = (rows: string): string => block(`  const values = [\n${rows}  ];\n`);
export const commaCases: GuardCase[] = [
  ['1,\n-1,\n', '1\n-1,\n', false],
  ['1,\n-1,\n', '1,\n-1\n', true],
  ['1,\n-1\n', '1,\n-1,\n', true],
  ['1,\n\n-1,\n', '1\n\n-1,\n', false],
].map(([before, after, accepted], index) => ({ name: `Trailing comma permission ${String(index)}`, accepted: accepted === true,
  parent: list(String(before)), changed: list(String(before)) + block(own),
  today: list(String(before)) + block(own + later), candidate: list(String(after)) + block(own + later) }));

export const newFileCases: GuardCase[] = [
  ...['test.skip(name, () => {});', "test('own' + suffix, () => {});", 't.test(name, () => {});'].map(call => ({
    name: `An unreadable later call prevents file deletion: ${call}`, accepted: false, newFile: true,
    parent: null, changed: "test('own', () => {});\n", today: `test('own', () => {});\n${call}\n`, candidate: null,
  })),
  { name: 'A later unreadable computed test stops deletion of an introduced file', accepted: false, newFile: true,
    parent: null, changed: "test('own', () => {});\n", today: "test('own', () => {});\ntest(name, () => {});\n", candidate: null },
  { name: 'An introduced computed call does not stop deletion of its own file', accepted: true, newFile: true,
    parent: null, changed: 'test(name, () => {});\n', today: 'test(name, () => {});\n', candidate: null },
];

export async function withGuardCase<T>(scenario: GuardCase, action: (result: Awaited<ReturnType<typeof checkTests>>,
  witness: () => ReturnType<typeof runWitness>) => Promise<T> | T): Promise<T> {
  return withRepo(async repo => {
    const path = scenario.newFile ? 'test/new.mjs' : 'test/a.mjs';
    const versions = new Map([[path, scenario]]);
    if (scenario.second) versions.set('test/b.mjs', { ...scenario, ...scenario.second });
    const updates = (version: keyof Versions): Updates => Object.fromEntries([...versions].map(([file, row]) =>
      [file, row[version] === null ? null : oldTest + row[version]]));
    await repo.commit('parent tests', updates('parent'));
    const commit = await repo.commit('change tests', { ...updates('changed'), 'src/a.mjs': source(2) });
    const change = await repo.change(commit);
    const base = await repo.commit('later tests', updates('today'));
    const after = await repo.commit('candidate tests', { ...updates('candidate'), 'src/a.mjs': source(1) });
    const result = await checkTests({ hub: repo.hub, base, after, change });
    const passing = { files: [file([record('old')])] };
    return action(result, () => runWitness({ hub: repo.hub, base, candidate: after, final: after, change,
      root: join(repo.root, 'witness'), target, baseline: baselineOf(passing, passing) }));
  });
}
