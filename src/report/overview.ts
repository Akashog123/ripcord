import type { ReportFacts } from './types.js';
import type { Summary } from './summarize.js';
import { html, markdown } from './text.js';
import { reportTime, timeZone } from './time.js';

function counts(f: ReportFacts, s: Summary): [string, string][] {
  const amount = '$' + ((f.spend.tirionMicros + f.spend.omegaMicros) / 1_000_000).toFixed(2);
  const cost = (f.ended === null ? 'spent so far' : 'spent') + (f.spend.estimated ? ' (estimated)' : '');
  return [[String(s.outcomes.ready), 'ready'], [String(s.readyBeyondGit), 'Git could not do'],
    s.compared === 0 ? [String(s.total), 'changes looked at'] : [String(s.matches) + ' of ' + String(s.controls), "same as Git's own undo"], [amount, cost]];
}
function unknownCost(f: ReportFacts): string {
  const runs = f.spend.unknownCalls;
  if (runs === 0) return '';
  return runs === 1 ? '1 run reported no cost and counts with an upper estimate.'
    : `${String(runs)} runs reported no cost and count with an upper estimate each.`;
}
export function htmlBigNumbers(f: ReportFacts, s: Summary): string {
  if (s.canaryBlocked) return unknownCost(f) ? '<p>' + html(unknownCost(f)) + '</p>' : '';
  return '<div class="numbers">' + counts(f, s).map(([count, label]) => '<div class="number"><strong>' + html(count) + '</strong>' + html(label) + (label.includes('spent') || count.startsWith('$') ? '<p>' + html(unknownCost(f)) + '</p>' : '') + '</div>').join('') + '</div>';
}
export function markdownBigNumbers(f: ReportFacts, s: Summary): string {
  if (s.canaryBlocked) return unknownCost(f);
  return counts(f, s).map(([count, label], index) => index === 3 ? markdown(label) + ' **' + markdown(count) + '**' : '**' + markdown(count) + '** ' + markdown(label)).join(' · ') + (unknownCost(f) ? '\n\n' + unknownCost(f) : '');
}
export function masthead(f: ReportFacts): string {
  const date = reportTime(f.started, f.utcOffsetMinutes).slice(0, 10);
  const repo = f.repo === 'unknown' ? '' : f.repo + ', ';
  return repo + 'night of ' + date + '. ' + timeZone(f.utcOffsetMinutes) + (f.utcOffsetMinutes === undefined ? ' (recorded offset missing).' : '.');
}
