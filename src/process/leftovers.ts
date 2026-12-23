import { basename, isAbsolute, parse, resolve } from 'node:path';
import { terminateOrphanTree, type Termination } from './tree.js';
import { listProcesses, type LeftoverDependencies, type ProcessInfo } from './process-list.js';
export { parsePsProcesses, parseWindowsProcesses, type ProcessInfo, type LeftoverDependencies } from './process-list.js';

import { ancestors, descendantPids, hasParent } from './process-relations.js';

export function folderMatches(commandLine: string, folder: string, windows: boolean): boolean {
  const normalize = (value: string): string => windows ? value.replaceAll('\\', '/').toLowerCase() : value;
  const text = normalize(commandLine);
  const path = normalize(folder).replace(/[\\/]$/u, '');
  let start = text.indexOf(path);
  while (start !== -1) {
    const previous = text[start - 1];
    const next = text[start + path.length];
    if ((previous === undefined || /[\s"'=:,]/u.test(previous)) && (next === undefined || /[\\/"'\s]/u.test(next))) return true;
    start = text.indexOf(path, start + path.length);
  }
  return false;
}

function programName(executable: string, windows: boolean): string {
  const name = basename(executable.replaceAll('\\', '/')).replace(/\.exe$/iu, '');
  return windows ? name.toLowerCase() : name;
}

const shells = new Set(['cmd', 'powershell', 'pwsh', 'sh', 'bash', 'dash', 'zsh']);

function isShell(row: ProcessInfo, windows: boolean): boolean {
  return shells.has(programName(row.executable, windows));
}

function addChildren(family: Set<number>, rows: ProcessInfo[], own: Set<number>): void {
  for (let previous = 0; previous !== family.size;) {
    previous = family.size;
    for (const row of rows) {
      const parent = rows.find(item => item.pid === row.ppid);
      if (parent && hasParent(row, parent) && family.has(parent.pid) && !own.has(parent.pid)) family.add(row.pid);
    }
  }
}

function protectedRows(rows: ProcessInfo[], folders: readonly string[], deps: LeftoverDependencies, windows: boolean): Set<number> {
  const programs = new Set((deps.programs ?? ['node', 'git', 'tirion']).map(name => programName(name, windows)));
  const allowed = (row: ProcessInfo): boolean => programs.has(programName(row.executable, windows));
  const matches = (row: ProcessInfo): boolean => folders.some(folder => folderMatches(row.commandLine, folder, windows));
  const protectedSet = ancestors(rows, deps.pid ?? process.pid);
  for (const row of rows) if (matches(row) && !allowed(row) && !isShell(row, windows)) protectedSet.add(row.pid);
  addChildren(protectedSet, rows, ancestors(rows, deps.pid ?? process.pid));
  if (deps.programs) for (const row of rows) if (!allowed(row)) protectedSet.add(row.pid);
  return protectedSet;
}

function matchingRows(rows: ProcessInfo[], folders: readonly string[], deps: LeftoverDependencies, windows: boolean): ProcessInfo[] {
  const protectedSet = protectedRows(rows, folders, deps, windows);
  const programs = new Set((deps.programs ?? ['node', 'git', 'tirion']).map(name => programName(name, windows)));
  return rows.filter(row => !protectedSet.has(row.pid) && (programs.has(programName(row.executable, windows)) || (!deps.programs && isShell(row, windows)))
    && folders.some(folder => folderMatches(row.commandLine, folder, windows)));
}

function checkedFolders(folders: string | readonly string[]): readonly string[] {
  const paths = typeof folders === 'string' ? [folders] : folders;
  for (const folder of paths) {
    if (!isAbsolute(folder) || resolve(folder).slice(parse(resolve(folder)).root.length).split(/[\\/]/u).filter(Boolean).length < 3) {
      throw new Error('Folder must be absolute and at least three levels deep');
    }
  }
  return paths;
}

export async function endProcessesUnder(folders: string | readonly string[], deps: LeftoverDependencies = {}): Promise<{ ended: number[]; survived: number[]; foreign: { pid: number; name: string }[] }> {
  const paths = checkedFolders(folders);
  const platform = deps.platform ?? process.platform;
  const windows = platform === 'win32';
  const list = async (): Promise<ProcessInfo[]> => {
    const rows = await listProcesses(deps, windows);
    if (!rows.some(row => row.pid === (deps.pid ?? process.pid))) throw new Error('Process listing does not contain our own process');
    return rows;
  };
  const ended = new Set<number>();
  const attempted = new Map<number, ProcessInfo>();
  const identities = new Map<number, string>();
  const matching = (rows: ProcessInfo[]): ProcessInfo[] => matchingRows(rows, paths, deps, windows);
  let lastRows: ProcessInfo[] | undefined;
  for (let pass = 0; pass < 3; pass++) {
    const rows = await list();
    const targets = matching(rows).filter(row => {
      const created = identities.get(row.pid);
      if (created !== undefined && created !== row.created) return false;
      identities.set(row.pid, row.created);
      return true;
    });
    if (!targets.length) { lastRows = rows; break; }
    for (const target of targets) await endOne(target, rows, { list, deps, platform, ended, attempted, protected: protectedRows(rows, paths, deps, windows) });
  }
  const finalRows = lastRows ?? await list();
  const survivors = survivingRows(finalRows, matching(finalRows), attempted, protectedRows(finalRows, paths, deps, windows));
  const names = survivors.map(row => `${programName(row.executable, windows)} (PID ${String(row.pid)})`).join(', ');
  if (survivors.length) process.emitWarning(`Recovery blocked by running processes: ${names}.`, { code: 'RIPCORD_SURVIVORS' });
  const survived = survivors.map(row => row.pid);
  const foreign = foreignRows(finalRows, paths, deps, windows);
  return { ended: [...ended].filter(pid => !survived.includes(pid)), survived, foreign };
}

function survivingRows(rows: ProcessInfo[], matching: ProcessInfo[], attempted: Map<number, ProcessInfo>, protectedSet: Set<number>): ProcessInfo[] {
  const byPid = new Map(rows.map(row => [row.pid, row]));
  const remembered = new Map([...attempted].filter(([pid, row]) => !byPid.has(pid) || byPid.get(pid)?.created === row.created));
  for (let previous = -1; previous !== remembered.size;) {
    previous = remembered.size;
    for (const row of rows) {
      const parent = remembered.get(row.ppid);
      if (!remembered.has(row.pid) && !protectedSet.has(row.pid) && parent && hasParent(row, parent)) remembered.set(row.pid, row);
    }
  }
  const matchingPids = new Set(matching.map(row => row.pid));
  return rows.filter(row => matchingPids.has(row.pid) || remembered.get(row.pid)?.created === row.created);
}

function foreignRows(rows: ProcessInfo[], paths: readonly string[], deps: LeftoverDependencies, windows: boolean): { pid: number; name: string }[] {
  const protectedSet = protectedRows(rows, paths, deps, windows);
  const own = ancestors(rows, deps.pid ?? process.pid);
  return rows.filter(row => protectedSet.has(row.pid) && !own.has(row.pid)
    && paths.some(folder => folderMatches(row.commandLine, folder, windows)))
    .map(row => ({ pid: row.pid, name: programName(row.executable, windows) }));
}

interface EndContext {
  list: () => Promise<ProcessInfo[]>;
  deps: LeftoverDependencies;
  platform: NodeJS.Platform;
  ended: Set<number>;
  attempted: Map<number, ProcessInfo>;
  protected: Set<number>;
}

async function endOne(target: ProcessInfo, rows: ProcessInfo[], context: EndContext): Promise<void> {
  try {
    const result = await endListedTree(target, rows, context);
    if (result === 'ended') context.ended.add(target.pid);
  } catch {
    // Only a fresh listing, not a failed signal or identity check, establishes survival.
    remember(target, context);
  }
}

async function endListedTree(target: ProcessInfo, rows: ProcessInfo[], context: EndContext): Promise<Termination | 'waiting'> {
  if (isShell(target, context.platform === 'win32')) {
    if (rows.some(row => hasParent(row, target))) return 'waiting';
    return endShell(target, context);
  }
  const descendants = descendantPids(target.pid, rows);
  const protectedSet = ancestors(rows, context.deps.pid ?? process.pid);
  if ([...protectedSet].some(pid => descendants.has(pid))) throw new Error('Refusing to end an ancestor tree');
  const shellsBelow = rows.filter(row => descendants.has(row.pid) && isShell(row, context.platform === 'win32'));
  const safeTree = shellsBelow.length === 0 && ![...descendants].some(pid => context.protected.has(pid));
  rememberTree(rows, descendants, context);
  if (safeTree && context.deps.killTree) {
    const unchanged = identityCheck(target, context);
    if (!await unchanged()) return 'changed';
    return await context.deps.killTree(target.pid, unchanged) ?? 'ended';
  }
  const targets = context.platform === 'win32' && safeTree ? [target]
    : rows.filter(row => descendants.has(row.pid) && !context.protected.has(row.pid) && !shellsBelow.includes(row)).reverse();
  let result: Termination = 'changed';
  for (const row of targets) {
    const outcome = await endRow(row, context, safeTree);
    if (row.pid === target.pid) result = outcome;
  }
  return result;
}

async function endShell(row: ProcessInfo, context: EndContext): Promise<Termination | 'waiting'> {
  const inspect = async (): Promise<'ready' | 'changed' | 'waiting'> => {
    const rows = await context.list();
    const current = rows.find(item => item.pid === row.pid);
    if (!current) return 'waiting';
    if (current.created !== row.created) return 'changed';
    return rows.some(item => hasParent(item, current)) ? 'waiting' : 'ready';
  };
  const state = await inspect();
  if (state !== 'ready') return state;
  const unchanged = async (): Promise<boolean> => await inspect() === 'ready';
  const result = context.deps.killProcess ? await context.deps.killProcess(row.pid, unchanged)
    : await terminateOrphanTree(row.pid, context.platform, unchanged, false);
  if (result !== 'changed') return result;
  const after = await inspect();
  return after === 'changed' ? 'changed' : 'waiting';
}

function rememberTree(rows: ProcessInfo[], descendants: Set<number>, context: EndContext): void {
  for (const row of rows) {
    if (descendants.has(row.pid) && !context.protected.has(row.pid)) remember(row, context);
  }
}

function remember(row: ProcessInfo, context: EndContext): void {
  context.attempted.set(row.pid, row);
}

async function endRow(row: ProcessInfo, context: EndContext, tree: boolean): Promise<Termination> {
  const unchanged = identityCheck(row, context);
  return context.deps.killProcess ? context.deps.killProcess(row.pid, unchanged)
    : terminateOrphanTree(row.pid, context.platform, unchanged, tree);
}

function identityCheck(row: ProcessInfo, context: EndContext): () => Promise<boolean> {
  return async () => (await context.list()).some(item => item.pid === row.pid && item.created === row.created);
}
