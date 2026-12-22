import assert from 'node:assert/strict';
import { copyFileSync, readFileSync } from 'node:fs';

const [mode, flag, requested, ...args] = process.argv.slice(2);
assert.ok(flag === '--session-id' || flag === '--resume');
assert.equal(args[args.indexOf(flag) + 1], requested);
assert.equal(args.includes(flag === '--resume' ? '--session-id' : '--resume'), false);
if (mode === 'file') {
  const result = args[args.indexOf('--result-file') + 1];
  assert.ok(result);
  copyFileSync(new URL('./tools-recorded/result.json', import.meta.url), result);
}
process.stdout.write(readFileSync(new URL('./tools-recorded/stream.jsonl', import.meta.url)));
