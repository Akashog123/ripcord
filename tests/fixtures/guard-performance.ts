import { origin, type BlameLine } from '../../src/rehearse/git-data.js';
import { fileRuleProblems } from '../../src/rehearse/test-file-rules.js';
import { preservationProblems } from '../../src/rehearse/test-preservation.js';

const row = (text: string, line: number, commit = 'parent', original = line): BlameLine =>
  ({ text, line, commit, original, title: '', time: 0 });

function repetitive(): { parent: BlameLine[]; changed: BlameLine[]; today: BlameLine[]; candidate: string } {
  const changed = [row("test('stress', () => {", 1),
    ...Array.from({ length: 4998 }, (_, i) => row(i % 2 ? '  own();' : '  keep();', i + 2, i % 2 ? 'change' : 'parent')),
    row('});', 5000)];
  const parent = changed.filter(row => row.commit === 'parent').map((row, i) => ({ ...row, line: i + 1 }));
  return { parent, changed, today: changed, candidate: parent.map(row => row.text).join('\n') };
}

function controls(): ReturnType<typeof repetitive> {
  const text = "test('stress', () => {\n" + '  if (enabled) {\n    before();\n  }\n'.repeat(1600) + '});';
  const parent = text.split('\n').map((text, i) => row(text, i + 1));
  const changed = [row("test('stress', () => {", 1),
    ...Array.from({ length: 1600 }, (_, i) => row('  own();', i + 2, 'change')),
    row('});', 1602, 'parent', parent.length)];
  const today = [...changed.slice(0, -1), row('  later();', 1602, 'later'), row('});', 1603, 'parent', parent.length)];
  return { parent, changed, today, candidate: text.replace(/\n\}\);$/u, '\n  later();\n});') };
}

export function measureGuard(restored: boolean): { elapsed: number; problems: string[] } {
  const fixture = restored ? controls() : repetitive();
  const data = { ...fixture, own: new Set(fixture.changed.filter(row => row.commit === 'change').map(origin)) };
  const parent = fixture.parent.map(row => row.text).join('\n');
  const changed = fixture.changed.map(row => row.text).join('\n');
  const patch = `@@ -1,${String(fixture.parent.length)} +1,${String(fixture.changed.length)} @@\n`
    + parent.split('\n').map(row => `-${row}\n`).join('') + changed.split('\n').map(row => `+${row}\n`).join('');
  const started = performance.now();
  const problems = [...preservationProblems('test/stress.mjs', parent, fixture.candidate, data),
    ...fileRuleProblems('test/stress.mjs', patch, fixture.candidate, data)];
  return { elapsed: performance.now() - started, problems };
}
