import { expect, it } from 'vitest';
import { lessonLine } from '../src/report/wording.js';
import { plainText } from '../src/report/presentation.js';
import { fullNight } from './fixtures/report-night.js';

it.each(['Refused: Lines remained. What worked: Restored logging.', 'Earlier attempt: Lines remain. Later attempt: Restored logging.'])(
  'names the source change first for stored lesson %s', text => {
    const facts = fullNight();
    const lesson = { text, from: 'c-aaaaaaaaa1', usedBy: [] };
    expect(plainText(lessonLine(lesson, facts))).toBe('#7381 Keep named params on nested routers. ' + text);
    expect(plainText(lessonLine({ ...lesson, usedBy: ['c-aaaaaaaaa2'] }, facts)))
      .toBe('#7381 Keep named params on nested routers. ' + text + ' The planner read it before #7382.');
  },
);
