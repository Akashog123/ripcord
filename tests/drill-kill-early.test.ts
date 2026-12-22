import { it } from 'vitest';
import { resumesAfterKill } from './fixtures/drill-kill.js';

it.each([1, 6, 15])('resumes after SIGKILL at step %i without duplicating finished work', resumesAfterKill, 900_000);
