import { test, vi } from 'vitest';
import { bracesPlace, creditPlace, headerPlaces, renamePlace, returnPlace } from './fixtures/row-places.js';

vi.setConfig({ testTimeout: 90_000 });
test.each(['test', 'outside'])('Owned braces cannot move around later rows in %s', bracesPlace);
test('A removed return can only return inside its old condition', returnPlace);
test.each(['later', 'change'])('A rename by the %s does not lose later assertions', renamePlace);
test('A later guard at its parent position cannot excuse the moved guard', creditPlace);
test('Git comparison includes sign-prefixed source and subsequent line numbers', headerPlaces);
