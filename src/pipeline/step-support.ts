import { dirname, join } from 'node:path';
import { Verdict, type Json, type Results } from '../durable/index.js';
import { SnapshotRefused, type Folder } from '../git/hub.js';
import type { WorkItem } from '../durable/index.js';
import type { Tools, PipelineContext, WitnessResult } from './tools.js';
import { commitAuthor } from './names.js';
import { evidenceName as nameOf } from './names.js';

import { json } from './state.js';
export { json } from './state.js';

export function prior<T>(results: Results, name: string, validate?: (value: Json) => T): T {
  const value = results[name];
  if (value === undefined || value === null) throw new Error(`Missing ${name} result`);
  return validate === undefined ? value as T : validate(value);
}

export function evidenceName(context: PipelineContext, file: string): string {
  return nameOf(context.shift.id, context.change.name, file);
}

export async function evidence(context: PipelineContext, file: string, value: unknown): Promise<string> {
  return context.tools.evidence.write(evidenceName(context, file), value);
}

export async function reject(context: PipelineContext, step: string, reason: string, facts: unknown): Promise<never> {
  const path = await evidence(context, `${step}-${context.tools.randomId()}`, { reason, facts });
  throw new Verdict(json(context, { reason, evidence: path, facts }));
}

export async function inFolder<T>(context: PipelineContext, commit: string, label: string, action: (folder: Folder) => Promise<T>): Promise<T> {
  const folder = await context.tools.hub.folder(commit, { root: context.prepared.root, label });
  try { return await action(folder); }
  finally { await closeFolders(context.tools, context.item, [folder]); }
}

export async function closeFolders(tools: Tools, item: WorkItem, folders: Iterable<Folder>): Promise<void> {
  for (const folder of folders) {
    let reason: string;
    try {
      const closed = await tools.hub.close(folder);
      if (closed.removed) continue;
      reason = closed.reason;
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    tools.durable.ledger.appendEvent({ shift: item.shift, item: item.key, kind: 'folder-retained', level: 'WARN',
      message: tools.redact(`Could not remove ${folder.path}: ${reason}`) });
  }
}

async function ignoredFiles(context: PipelineContext, folder: Folder, ignored: readonly string[], files: readonly string[]): Promise<string[]> {
  const candidates = files.filter(file => ignored.some(entry => entry.endsWith('/') ? file.startsWith(entry) : file === entry));
  const present: string[] = [];
  for (const file of candidates) {
    try { await context.tools.files.readFile(join(folder.path, file)); present.push(file); }
    catch (error) {
      if (!(error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR'].includes(String(error.code)))) throw error;
    }
  }
  return present;
}
export async function snapshot(context: PipelineContext, folder: Folder, parent: string, step: string) {
  try {
    const result = await context.tools.hub.snapshot(folder, { parent, message: `Ripcord ${step}`, author: commitAuthor });
    const files = Object.values(context.change.files).flat();
    if (!result.ignoredComplete) {
      await reject(context, step, 'Git could not list all ignored files', {});
    }
    const ignored = await ignoredFiles(context, folder, result.ignored, files);
    if (ignored.length) await reject(context, step, 'Files of the change were ignored by Git', { files: ignored });
    return result;
  } catch (error) {
    if (error instanceof SnapshotRefused) await reject(context, step, error.message, {});
    throw error;
  }
}

export async function validateEdits(context: PipelineContext, commit: string, changed: string[], allowed: readonly string[], step: string): Promise<void> {
  const forbidden = changed.filter(file => !allowed.includes(file));
  if (forbidden.length) await reject(context, step, 'Files changed without permission', { files: forbidden });
  const markers: { file: string; line: number; text: string }[] = [];
  for (const file of changed) {
    const text = await context.tools.changes.readVersion(context.tools.hub, commit, file);
    let inside = false;
    for (const [index, line] of (text ?? '').split('\n').entries()) {
      if (/^<<<<<<<(?: |$)/u.test(line)) inside = true;
      if (inside && /^(?:<<<<<<<|=======|>>>>>>>)(?: |$)/u.test(line)) markers.push({ file, line: index + 1, text: line });
      if (/^>>>>>>>(?: |$)/u.test(line)) inside = false;
    }
  }
  if (markers.length) await reject(context, step, 'Conflict markers remain', { lines: markers.slice(0, 20) });
}

export async function witness(context: PipelineContext, candidate: string, final: string, label: string, signal?: AbortSignal): Promise<WitnessResult> {
  const result = await context.tools.suite.runWitness({ hub: context.tools.hub, base: context.base, candidate, final,
    change: context.change, root: context.prepared.root, target: context.tools.target, baseline: context.baseline,
    nodeModules: context.prepared.nodeModules, ...(signal === undefined ? {} : { signal }) });
  const path = await evidence(context, label, result);
  return { verdict: result.verdict, same: result.suite.same, noticedCount: result.noticed.length,
    noticed: result.noticed.slice(0, 50).map(test => ({ file: test.file, name: test.test?.name ?? test.key ?? 'unknown' })),
    damage: result.damage, checks: result.checks, suite: result.suite, evidence: path,
    ...(result.checkMinutes === undefined ? {} : { checkMinutes: result.checkMinutes }) };
}

export { commands } from './commands.js';

export async function putMarkers(context: PipelineContext, folder: Folder, markers: Record<string, string>): Promise<void> {
  for (const [file, text] of Object.entries(markers)) {
    const path = join(folder.path, file);
    await context.tools.files.mkdir(dirname(path), { recursive: true });
    await context.tools.files.writeFile(path, text);
  }
}
