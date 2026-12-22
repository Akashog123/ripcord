import type { Step } from '../durable/index.js';
import type { PipelineContext, ProbeResult } from './tools.js';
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
          let commit: string | null = null;
          if (undo.state === 'clean') {
            const saved = await snapshot(context, folder, base, 'revert');
            commit = saved.commit;
            await tools.hub.keep(name, commit);
          }
          return json(context, { state: undo.state, conflicts: undo.conflicts, commit });
        });
      },
      async reconcile() {
        const commit = await tools.hub.kept(name);
        return commit === undefined ? undefined : json(context, { state: 'clean', conflicts: { source: [], tests: [], other: [] }, commit });
      },
    },
    { id: 'witness',
      async run(results, signal) {
        const undo = prior<ProbeResult>(results, 'revert');
        if (undo.state !== 'clean' || undo.commit === null) return null;
        const candidate = await tools.hub.compose({ base, take: [{ from: undo.commit, paths: change.files.source }],
          message: 'Ripcord probe source', author: commitAuthor });
        return json(context, await witness(context, candidate.commit, undo.commit, 'probe-witness', signal ?? context.signal));
      },
    },
  ];
}
