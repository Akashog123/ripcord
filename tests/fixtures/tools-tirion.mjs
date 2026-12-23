import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { overloadedError } from './tools-provider.mjs';

const [mode, ...args] = process.argv.slice(2);
const resultPath = args[args.indexOf('--result-file') + 1];
const sessionIndex = Math.max(args.indexOf('--session-id'), args.indexOf('--resume'));
const requested = args[sessionIndex + 1] ?? '';
const state = resultPath ? join(dirname(resultPath), 'session-id') : undefined;
const resumed = args.includes('--resume');
function ownId() {
  if (resumed && /^sess_[a-f\d]+$/u.test(requested)) return requested;
  if (resumed && state && existsSync(state)) return readFileSync(state, 'utf8');
  return `sess_${randomBytes(8).toString('hex')}`;
}
const sessionId = ownId();
if (state) writeFileSync(state, sessionId);
const data = { session_id: sessionId, exit_classification: 'success', final_text: 'done', sandbox_degraded: false,
  usage: { turn: { input_tokens: 3, output_tokens: 2, estimated_usd_micros: 9 }, session: { input_tokens: 10, output_tokens: 2, estimated_usd_micros: 27 } } };
/** @param {string} type @param {unknown} value */
function event(type, value) { process.stdout.write(`${JSON.stringify({ type, data: value, ts_unix_ms: Date.now() })}\n`); }
event('stream_header', { schema_version: 1, session_id: sessionId });
if (mode === 'unavailable') process.exit(75);
if (mode === 'overloaded') { process.stderr.write(`${overloadedError}\n`); process.exitCode = 1; data.exit_classification = 'failure'; }
if (mode === 'answer-overloaded') data.final_text = overloadedError;
if (mode === 'stdout-overloaded') process.stdout.write(`${overloadedError}\n`);
if (mode === 'tool-overloaded') event('tool_call_completed', { tool_name: 'shell', content: { stderr: overloadedError } });
if (mode === 'refused') data.exit_classification = 'permission_fail';
if (mode === 'budget') data.exit_classification = 'budget_cap';
if (mode === 'fail') { data.exit_classification = 'incomplete'; process.exitCode = 1; }
if (mode === 'degraded') data.sandbox_degraded = true;
if (mode === 'connection-classified') data.exit_classification = 'connection_lost';
if (mode === 'stdout-error') process.stdout.write('error: ECONNREFUSED from a repository test\n');
if (mode === 'stderr-test') process.stderr.write('Test failure: ECONNREFUSED\n');
if (mode === 'stderr-error') { process.stderr.write('error: connection refused by model proxy\n'); data.exit_classification = 'failure'; }
if (mode === 'secret') data.final_text = `secret ${process.env.PROXY_ACCESS ?? ''} ${'x'.repeat(5000)}`;
if (mode === 'inspect') data.final_text = JSON.stringify({ args, env: Object.keys(process.env) });
function complete() {
  const outcome = { status: ['success', 'incomplete'].includes(data.exit_classification) ? 'completed' : 'failed' };
  event('tool_call_started', { call_id: 'call_fixture', name: 'read_slice', arguments: { path: 'b.js' } });
  event('text_delta', data.final_text);
  event('completed', { cost: data.usage.turn, cost_scope: 'turn', text: data.final_text, outcome });
  event('session_usage', { cost: data.usage.session, cost_scope: 'session' });
  event('run_outcome', { outcome });
  if (mode !== 'noise' && resultPath) writeFileSync(resultPath, JSON.stringify(data));
}
if (['unpriced-text', 'unpriced-tool', 'unpriced-empty', 'unpriced-result-text', 'unpriced-result-tool'].includes(mode)) {
  if (['unpriced-text', 'unpriced-result-text'].includes(mode)) event('text_delta', 'I am inspecting the rollback.');
  if (['unpriced-tool', 'unpriced-result-tool'].includes(mode)) event('tool_call_started', { name: 'read_slice', arguments: { path: 'b.js' } });
  if (mode.startsWith('unpriced-result-') && resultPath) {
    writeFileSync(resultPath, JSON.stringify({ session_id: sessionId, exit_classification: 'failure', sandbox_degraded: false }));
  }
  process.stderr.write('error: provider stream failed\n');
  process.exitCode = 1;
} else if (mode === 'half') { process.stdout.write('{"type":"text_delta","data":'); setInterval(() => undefined, 1000); }
else if (mode === 'silent') setInterval(() => undefined, 1000);
else if (mode === 'child') {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => undefined, 1000)'], { env: {}, shell: false, stdio: 'inherit' });
  if (resultPath) writeFileSync(`${resultPath}.pid`, String(child.pid));
  process.exit(0);
} else if (mode === 'stderr') {
  const timer = setInterval(() => { process.stderr.write('still working\n'); }, 20);
  setTimeout(() => { clearInterval(timer); complete(); }, 500);
} else {
  complete();
  if (mode === 'noise') process.stdout.write('last bit of noise\n');
}
