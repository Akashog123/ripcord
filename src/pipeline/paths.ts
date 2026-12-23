import type { Hub } from '../git/hub.js';
import { followFiles } from '../rehearse/trace-files.js';
import type { FileRoles } from '../target/target.js';
import type { PipelineContext } from './tools.js';

const resolved = new WeakMap<Hub, Map<string, Promise<FileRoles>>>();

export function currentFiles({ tools, change, base }: Pick<PipelineContext, 'tools' | 'change' | 'base'>): Promise<FileRoles> {
  let entries = resolved.get(tools.hub);
  if (!entries) { entries = new Map(); resolved.set(tools.hub, entries); }
  const key = `${change.commit}:${base}`;
  const saved = entries.get(key);
  if (saved) return saved;
  const pending = followFiles(tools.hub, change.commit, base, Object.values(change.files).flat()).then(names => {
    const paths = (files: readonly string[]) => [...new Set(files.map(file => names.get(file) ?? file))];
    return { source: paths(change.files.source), tests: paths(change.files.tests), other: paths(change.files.other) };
  });
  entries.set(key, pending);
  void pending.catch(() => { entries.delete(key); });
  return pending;
}
