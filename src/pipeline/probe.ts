import { Verdict, type Step } from '../durable/index.js';
import type { PipelineContext, ProbeResult } from './tools.js';
import { changeRoles, isDocument } from '../rehearse/revert.js';
import { disputedFiles } from './disputed-files.js';
import { currentFiles } from './paths.js';
import { commitAuthor, keptName } from './names.js';
import { inFolder, json, prior, snapshot, witness } from './step-support.js';

export function probe(context: PipelineContext): Step[] {
  const { tools, base, change } = context;
  const name = keptName(context.shift.id, change.commit, 'git-undo');
  return [
    { id: 'revert',
      async run() {
        return inFolder(context, base, 'probe', async folder => {
          const undo = await tools.gitUndo({ hub: tools.hub, base, change, folder, target: tools.target });
          const disputed = await disputedFiles(context, undo);
          let commit: string | null = null;
          if (undo.state === 'clean' && !disputed.length) {
            const saved = await snapshot(context, folder, base, 'revert');
            commit = saved.commit;
            await tools.hub.keep(name, commit);
          }
          return json(context, { state: undo.state, conflicts: undo.conflicts, documents: undo.documents, commit,
            ...(disputed.length ? { disputed } : {}) });
        });
      },
      async reconcile() {
        const commit = await tools.hub.kept(name);
        if (commit === undefined) return undefined;
        const touched = (await tools.hub.git.run(['diff', '--name-only', '--no-renames', '-z', base, commit, '--'])).split('\0').filter(Boolean);
        const documents = changeRoles(touched, change, tools.target).other.filter(isDocument);
        return json(context, { state: 'clean', conflicts: { source: [], tests: [], other: [] }, documents, commit });
      },
    },
    { id: 'witness',
      async run(results, signal) {
        const undo = prior<ProbeResult>(results, 'revert');
        if (undo.disputed?.length) throw new Verdict({
          reason: "Git's undo and the crew do not agree where a file of this change is now", file: undo.disputed[0] ?? '', files: undo.disputed,
        });
        if (undo.state !== 'clean' || undo.commit === null) return null;
        const candidate = await tools.hub.compose({ base, take: [{ from: undo.commit, paths: [...(await currentFiles(context)).source, ...(undo.documents ?? [])] }],
          message: 'Ripcord probe source', author: commitAuthor });
        return json(context, await witness(context, candidate.commit, undo.commit, 'probe-witness', signal ?? context.signal));
      },
    },
  ];
}
