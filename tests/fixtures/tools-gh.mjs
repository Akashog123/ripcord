import { appendFileSync, existsSync, writeFileSync } from 'node:fs';

const [mode, state = '', ...args] = process.argv.slice(2);
appendFileSync(`${state}.log`, `${JSON.stringify(args)}\n`);
const merged = existsSync(`${state}.merged`);
const open = existsSync(`${state}.closed`) ? 'CLOSED' : 'OPEN';
const pr = { number: 7, state: merged ? 'MERGED' : open, mergeCommit: merged ? { oid: 'c'.repeat(40) } : null, headRefOid: mode === 'mismatch' ? 'b'.repeat(40) : 'a'.repeat(40), headRefName: 'ripcord/undo-abc', url: 'https://github.com/example/fork/pull/7', isDraft: mode === 'wrong-draft', baseRefName: mode === 'wrong-base' ? 'other' : 'main', isCrossRepository: mode === 'cross' };
if (args.includes('list') && mode === 'list-all') {
  process.stdout.write(JSON.stringify(Array.from({ length: 300 }, (_, index) => ({ ...pr, number: index + 1,
    headRefName: index === 0 ? 'feature/ripcord-not-a-rollback' : `ripcord/undo-${String(index)}` }))));
} else if (args.includes('list')) process.stdout.write(JSON.stringify(['existing', 'mismatch', 'wrong-draft', 'wrong-base', 'cross'].includes(mode) || existsSync(state) ? [pr] : []));
else if (args.includes('create')) {
  writeFileSync(state, 'created');
  if (mode === 'lost') { process.stderr.write('network connection lost\n'); process.exitCode = 1; }
  else process.stdout.write(pr.url);
} else if (args.includes('merge')) writeFileSync(`${state}.merged`, 'merged');
else if (args.includes('view')) process.stdout.write(JSON.stringify(pr));
else if (args.includes('close')) {
  writeFileSync(`${state}.closed`, 'closed');
  if (mode === 'close-lost') { process.stderr.write('network connection lost\n'); process.exitCode = 1; }
}
