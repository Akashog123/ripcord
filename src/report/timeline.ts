import type { Card, ReportFacts } from './types.js';
import { duration, html, markdown, plural } from './text.js';
import { clock, reportTime } from './time.js';
import { reference } from './names.js';
import { plainText } from './presentation.js';
import { summarize } from './summarize.js';
import { axis } from './timeline-axis.js';

export interface Bar { card: Card; from: number; to: number; row: number }
export function timelineBars(f: ReportFacts): Bar[] {
  const spans = (f.spans ?? []).flatMap((span) => {
    const card = f.cards.find((card) => card.name === span.name);
    const from = Date.parse(span.from), to = Date.parse(span.to);
    return card === undefined || !Number.isFinite(from + to) || to <= from ? [] : [{ card, from, to }];
  }).sort((a, b) => a.from - b.from || a.to - b.to || a.card.name.localeCompare(b.card.name));
  const ends: number[] = [];
  return spans.map((span) => {
    let row = ends.findIndex((end) => end <= span.from);
    if (row === -1) row = ends.length;
    ends[row] = span.to;
    return { ...span, row };
  });
}
export function cardAnchor(card: Card): string { return encodeURIComponent(card.name); }
function lastAlive(event: ReportFacts['restarts'][number]): string {
  return event.downMinutes === null ? event.at : new Date(Date.parse(event.at) - event.downMinutes * 60_000).toISOString();
}
function restartTiming(f: ReportFacts, event: ReportFacts['restarts'][number]): string {
  const before = event.downMinutes === null ? 'last sign of life not recorded' : 'last sign of life ' + clock(lastAlive(event), f.utcOffsetMinutes);
  const stopped = event.stoppedByHand ? 'stopped by hand, ' : '';
  return stopped + before + ', back at ' + clock(event.at, f.utcOffsetMinutes)
    + ' (' + (event.downMinutes === null ? 'after an unknown time' : duration(event.downMinutes) + ' later') + ')';
}
export function restartText(f: ReportFacts, event: ReportFacts['restarts'][number]): string {
  const restarted = event.interrupted.filter(entry => typeof entry.step === 'string' && f.starts?.some(start => start.item === entry.item
    && typeof start.step === 'string' && start.step === entry.step && Date.parse(start.at) > Date.parse(event.at))).length;
  const interrupted = event.interrupted.length - restarted;
  const counts = [restarted > 0 ? String(restarted) + ' started again' : '',
    interrupted > 0 ? String(interrupted) + ' interrupted' : ''].filter(Boolean);
  return restartTiming(f, event) + ', ' + plural(event.kept, 'finished step') + ' kept'
    + (counts.length ? ', ' + counts.join(', ') : '');
}
function outageTime(f: ReportFacts, at: string): string {
  return reportTime(at, f.utcOffsetMinutes).slice(0, 10) === reportTime(f.started, f.utcOffsetMinutes).slice(0, 10)
    ? clock(at, f.utcOffsetMinutes) : reportTime(at, f.utcOffsetMinutes);
}
export function outageText(f: ReportFacts, event: ReportFacts['outages'][number]): string {
  const service = event.service === 'Models' ? 'The model server' : event.service;
  const length = event.minutes === null ? ', length not known' : ' for ' + duration(event.minutes);
  const from = event.from === undefined ? '' : ', ' + outageTime(f, event.from);
  const to = event.to === undefined ? '; end not recorded' : ' to ' + outageTime(f, event.to);
  return service + ' was not reachable' + length + from + to + '.';
}
function bounds(f: ReportFacts, bars: Bar[]): { from: number; to: number } {
  const times = [Date.parse(f.started), Date.parse(f.ended ?? ''), ...bars.flatMap((bar) => [bar.from, bar.to]),
    ...f.outages.flatMap(event => [Date.parse(event.from ?? ''), Date.parse(event.to ?? '')]), ...f.restarts.flatMap(event => [Date.parse(lastAlive(event)), Date.parse(event.at)])].filter(Number.isFinite);
  return { from: Math.min(...times), to: Math.max(...times) };
}
interface Hour { at: number; label: string; finished: number; ready: number; events: string[] }
export function timelineHours(f: ReportFacts): Hour[] {
  const bars = timelineBars(f);
  if (bars.length === 0) return [];
  const range = bounds(f, bars), offset = (f.utcOffsetMinutes ?? 0) * 60_000;
  const start = Math.floor((range.from + offset) / 3_600_000) * 3_600_000 - offset;
  const hours: Hour[] = [];
  for (let at = start; at <= range.to; at += 3_600_000) {
    const finished = bars.filter((bar) => bar.to >= at && bar.to < at + 3_600_000);
    const events = f.restarts.filter((event) => Date.parse(lastAlive(event)) >= at && Date.parse(lastAlive(event)) < at + 3_600_000)
      .map((event) => restartText(f, event));
    events.push(...f.outages.filter((event) => Date.parse(event.from ?? '') >= at && Date.parse(event.from ?? '') < at + 3_600_000)
      .map((event) => outageText(f, event)));
    hours.push({ at, label: reportTime(new Date(at).toISOString(), f.utcOffsetMinutes), finished: finished.length,
      ready: finished.filter((bar) => bar.card.outcome === 'ready').length, events });
  }
  return hours;
}
export function markdownTimeline(f: ReportFacts): string[] {
  const hours = timelineHours(f);
  if (hours.length === 0) return [];
  const undated = f.outages.filter((event) => event.from === undefined).map((event) => outageText(f, event) + ' (time not recorded)');
  const table = ['| Hour | Changes finished | Of these ready | What else happened |', '| --- | --- | --- | --- |',
    ...hours.map((hour) => '| ' + markdown(hour.label, true) + ' | ' + String(hour.finished) + ' | ' + String(hour.ready) + ' | ' + markdown(hour.events.join('; '), true) + ' |')].join('\n');
  return ['## The night, hour by hour', table, ...undated.map((event) => markdown(event))];
}
function barLabel(bar: Bar, f: ReportFacts): string {
  return plainText(reference(bar.card)) + ': ' + bar.card.outcome + ', ' + clock(new Date(bar.from).toISOString(), f.utcOffsetMinutes)
    + ' to ' + clock(new Date(bar.to).toISOString(), f.utcOffsetMinutes);
}
function svgRestarts(f: ReportFacts, x: (time: number) => string, height: number): string {
  return f.restarts.map((event, index) => {
    const time = Date.parse(lastAlive(event));
    if (!Number.isFinite(time)) return '';
    const at = x(time);
    const label = restartText(f, event);
    return `<g class="restart"><title>${html(label)}</title><line x1="${at}" x2="${at}" y1="28" y2="${String(height - 46)}"></line><text x="${at}" y="${String(height - 28 + index % 2 * 16)}">${html(restartTiming(f, event))}</text></g>`;
  }).join('');
}
export function htmlTimeline(f: ReportFacts): string {
  const bars = timelineBars(f);
  if (bars.length === 0) return '';
  const range = bounds(f, bars), span = Math.max(1, range.to - range.from);
  const shortest = Math.min(...bars.map((bar) => bar.to - bar.from));
  const width = Math.max(300, Math.ceil(span / shortest * 3) + 32);
  const plotBottom = 32 + (Math.max(...bars.map((bar) => bar.row)) + 1) * 28;
  const height = plotBottom + 12 + (f.restarts.length === 0 ? 0 : 40);
  const length = (time: number): string => String(time / span * (width - 32) / width * 100) + '%';
  const x = (time: number): string => String((16 + (time - range.from) / span * (width - 32)) / width * 100) + '%';
  const summary = plural(bars.length, 'finished change') + ' from ' + reportTime(new Date(range.from).toISOString(), f.utcOffsetMinutes)
    + ' to ' + reportTime(new Date(range.to).toISOString(), f.utcOffsetMinutes) + '; ' + plural(bars.filter((bar) => bar.card.outcome === 'ready').length, 'ready rollback')
    + '; ' + (f.restarts.length === 0 ? 'no restarts' : plural(f.restarts.length, 'restart')) + '; ' + plural(f.outages.length, 'outage') + '.';
  const bands = f.outages.map((event) => {
    const from = Math.max(range.from, Date.parse(event.from ?? '')), to = Math.min(range.to, Date.parse(event.to ?? ''));
    if (!Number.isFinite(from + to) || to <= from) return '';
    return `<rect class="outage" x="${x(from)}" y="28" width="${length(to - from)}" height="${String(plotBottom - 28)}"><title>${html(outageText(f, event))}</title></rect>`;
  }).join('');
  const rectangles = bars.map((bar) => `<a href="#${html(cardAnchor(bar.card))}"><rect class="bar ${bar.card.outcome === 'ready' ? 'ready' : 'refused'}" x="${x(bar.from)}" y="${String(32 + bar.row * 28)}" width="${length(bar.to - bar.from)}" height="20"><title>${html(barLabel(bar, f))}</title></rect></a>`).join('');
  const totals = summarize(f);
  const activity = [totals.workedMinutes === null ? '' : duration(totals.workedMinutes) + ' worked',
    totals.idleMinutes === null ? '' : duration(totals.idleMinutes) + ' idle', totals.restarts === 0 ? 'no restarts' : plural(totals.restarts, 'restart')].filter(Boolean).join(', ');
  const legend = [bars.some((bar) => bar.card.outcome === 'ready') ? 'Blue: ready.' : '',
    bars.some((bar) => bar.card.outcome !== 'ready') ? 'Grey outline: not ready, with a reason on the card.' : '',
    f.restarts.length === 0 ? '' : 'Vertical line: restart.', bands === '' ? '' : 'Light band: outage.'].filter(Boolean).join(' ');
  return '<h2>The night</h2><p class="legend">' + html(activity) + '</p><div class="timeline"><svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + html(summary)
    + '" width="100%" style="min-width:' + String(width) + 'px" height="' + String(height) + '"><title>' + html(summary) + '</title>'
    + axis(range, f.utcOffsetMinutes, x) + bands + rectangles + svgRestarts(f, x, height) + '</svg></div><p class="legend">' + html(legend) + '</p>'
    + f.outages.slice(0, 3).map(event => '<p>' + html(outageText(f, event)) + '</p>').join('')
    + (f.outages.length > 3 ? '<p>and ' + String(f.outages.length - 3) + ' more, listed in the technical details</p>' : '');
}
