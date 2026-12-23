import { test, vi } from 'vitest';
import { additionGap, duplicateGap, exceptionsGap, headerGap, honestGap, mixedGap, outsideGap } from './fixtures/guard-gaps.js';

vi.setConfig({ testTimeout: 90_000 });

test.each(['comment', 'template', 'closure', 'order'])('Mixed assertions reject %s edits', mixedGap);
test.each(['helper', 'constant', 'loop'])('Foreign text stays protected in a %s', outsideGap);
test.each([[true, false], [true, true], [false, true], [false, false]])(
  'Later duplicate credit requires survival: own %s, later %s', duplicateGap);
test('Hunk rows beginning with signs are source, including later removals', headerGap);
test('Test additions retain sign-prefixed source and subsequent locations', additionGap);
test.each(['test', 'helper', 'loop'])('A %s restores punctuation only at its removed multiplicity', honestGap);
test('Mixed tests retain the comma and recount exceptions', exceptionsGap);
