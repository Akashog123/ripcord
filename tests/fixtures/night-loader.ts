import { registerHooks } from 'node:module';
await import(new URL('./durable-loader.ts', import.meta.url).href);

// Keep the real durable implementations without loading the SDK's unrelated services in every crash child.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== '@future-agi/omega-core') return next(specifier, context);
    const root = next(specifier, context).url;
    const exports = ([
      ['runVerifiedTaskTree', 'verified-task-tree.js'],
      ['OmegaSpendBudgetExceededError', 'spend-budget.js'],
      ['planOmegaDurableTaskRecovery, runOmegaDurableTaskEpoch', 'durable-task.js'],
      ['SqliteMemoryStore, SqliteOmegaDurableTaskJournalStore', 'sqlite.js'],
    ] as const).map(([names, file]) => `export { ${names} } from ${JSON.stringify(new URL(file, root).href)};`).join('\n');
    return { url: 'data:text/javascript,' + encodeURIComponent(exports), shortCircuit: true };
  },
});
