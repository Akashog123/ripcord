import { dirname, resolve } from 'node:path';
import { matches } from '../target/target.js';
import type { PipelineContext } from './tools.js';
import { currentFiles } from './paths.js';

function quotable(path: string): boolean { return !/["'$`%!\0\r\n]/u.test(path); }
function quote(path: string): string { return `"${path.replaceAll('\\', '/')}"`; }
export function programs(context: PipelineContext): string[] {
  return context.tools.target.checks.flatMap(check => {
    const program = check.args[0]?.replaceAll('{deps}', dirname(context.prepared.nodeModules));
    return program && /(?:^|[/\\])eslint\.js$/u.test(program) && quotable(program) && !/[{}]/u.test(program) ? [resolve(program)] : [];
  });
}
export async function commands(context: PipelineContext): Promise<string[]> {
  const current = await currentFiles(context);
  const tests = current.tests.filter(file => matches(file, context.tools.target.testFiles) && quotable(file) && !/[*?{}]/u.test(file));
  const files = current.source.filter(quotable);
  return [`git show ${context.change.commit}`, 'git diff', 'git log -5 --oneline', 'git status',
    ...files.map(file => `git blame -- ${quote(file)}`),
    ...tests.map(file => `node --test ${quote(file)}`), ...programs(context).map(program => `node ${quote(program)} .`)];
}
