import { clock } from './time.js';
import { html } from './text.js';

export interface Range { from: number; to: number }
export function timelineTicks(range: Range, offset = 0): number[] {
  const shift = offset * 60_000;
  const candidates = [5, 15, 30, 60].map((minutes) => {
    const step = minutes * 60_000;
    const first = Math.ceil((range.from + shift) / step) * step - shift;
    const ticks = [range.from];
    for (let at = first; at < range.to; at += step) {
      if (at - range.from >= step / 5 && range.to - at >= step / 5) ticks.push(at);
    }
    ticks.push(range.to);
    return ticks;
  });
  const scored = candidates.toSorted((a, b) => Math.abs(a.length - 6) - Math.abs(b.length - 6));
  const ticks = scored.find((ticks) => ticks.length >= 4 && ticks.length <= 9) ?? scored[0] ?? [];
  // Endpoint labels and short-range subdivisions keep short strips readable without extending the night.
  while (ticks.length < 4) {
    let index = 0;
    for (let i = 1; i < ticks.length - 1; i++) {
      if ((ticks[i + 1] ?? 0) - (ticks[i] ?? 0) > (ticks[index + 1] ?? 0) - (ticks[index] ?? 0)) index = i;
    }
    ticks.splice(index + 1, 0, ((ticks[index] ?? range.from) + (ticks[index + 1] ?? range.to)) / 2);
  }
  if (ticks.length <= 9) return ticks;
  const stride = Math.ceil((ticks.length - 2) / 7);
  return ticks.filter((_, index) => index === 0 || index === ticks.length - 1 || index % stride === 0);
}
export function axis(range: Range, offset: number | undefined, x: (at: number) => string): string {
  const ticks = timelineTicks(range, offset);
  return ticks.map((at, index) => {
    const anchor = index === 0 ? 'start' : 'middle';
    const align = index === ticks.length - 1 ? 'end' : anchor;
    return `<text x="${x(at)}" y="18" text-anchor="${align}">${html(clock(new Date(at).toISOString(), offset))}</text>`;
  }).join('');
}
