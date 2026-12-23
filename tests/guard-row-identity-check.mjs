import { removedHelperChildren, shiftedSuite, survivingChild, unwrappedSuites } from './fixtures/guard-row-identity.ts';

for (const kind of ['own above', 'later above', 'deleted above']) await shiftedSuite(kind);
await unwrappedSuites();
for (const kind of ['skip', 'conditional', 'pass', 'fail']) await survivingChild(kind);
await removedHelperChildren();
console.log('All nine row-identity repository regressions passed');
