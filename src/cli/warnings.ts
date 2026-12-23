export function routeWarning(warning: Error & { code?: string }, own: (message: string) => void, other: (warning: Error) => void): void {
  if (warning.name === 'ExperimentalWarning' && warning.message === 'SQLite is an experimental feature and might change at any time') return;
  if (warning.code?.startsWith('RIPCORD_')) { own(warning.message); return; }
  other(warning);
}
export function installWarnings(own: (message: string) => void): () => void {
  const original = process.listeners('warning');
  for (const listener of original) process.removeListener('warning', listener);
  const listener = (warning: Error): void => {
    routeWarning(warning, own, value => { for (const previous of original) previous.call(process, value); });
  };
  process.on('warning', listener);
  return () => {
    process.removeListener('warning', listener);
    for (const previous of original) process.on('warning', previous);
  };
}
