import { join } from 'node:path';
import type { Config } from '../config.js';
import type { HeadlineFacts } from '../crew/types.js';
import { templateHeadline } from '../crew/headline.js';
import type { Shift } from '../durable/ledger.js';
import type { Tools } from '../pipeline/tools.js';
import { meteredTools } from '../pipeline/meter.js';
import { json } from '../pipeline/state.js';
import { collectFacts } from '../report/collect.js';
import { object } from '../report/collect-journal.js';
import { writeReports } from '../report/index.js';
import { summarize } from '../report/summarize.js';
import type { ReportFacts } from '../report/types.js';
import type { Locations } from './paths.js';

export function headlineFacts(facts: ReportFacts): HeadlineFacts {
  const summary = summarize(facts);
  return { counts: { ...summary.outcomes, readyHard: summary.readyBeyondGit, checked: summary.total - summary.outcomes.not_checked },
    names: facts.cards.map(card => card.name), hours: Math.round((facts.workedMinutes ?? 0) / 6) / 10, restarts: facts.restarts.length };
}
async function traceFiles(tools: Tools, shift: string): Promise<void> {
  const events = tools.durable.ledger.events().filter(event => event.shift === shift);
  const known = new Set(events.filter(event => event.kind === 'trace-file').map(event => object(event.data).id));
  for (const item of tools.durable.ledger.items(shift)) {
    for (const record of await tools.durable.journal.list({ taskId: item.key })) {
      const id = object(record.result).traceId;
      if (typeof id !== 'string' || known.has(id)) continue;
      const start = events.findLast(event => event.kind === 'program-start' && Date.parse(event.time) <= Date.parse(record.updatedAt));
      const file = object(start?.data).traceFile;
      if (typeof file !== 'string') continue;
      tools.durable.ledger.appendEvent({ shift, item: item.key, level: 'INFO', kind: 'trace-file', message: 'Crew trace recorded.', data: { id, file } });
      known.add(id);
    }
  }
}
async function finalHeadline(tools: Tools, facts: ReportFacts): Promise<void> {
  const ledger = tools.durable.ledger;
  const events = ledger.events().filter(event => event.shift === facts.shift);
  if (!facts.ended) return;
  const stored = ledger.items(facts.shift).find(item => item.name === 'headline');
  if (events.some(event => event.kind === 'headline')) {
    if (stored?.closed === null) ledger.closeItem(stored.key, 'not_checked', 'Final headline completed.');
    return;
  }
  const item = ledger.addItem({ shift: facts.shift, name: 'headline', title: 'Final headline', payload: null });
  const crew = meteredTools(tools, item.key).crew;
  const input = headlineFacts(facts);
  let result = templateHeadline(input);
  if (!events.some(event => event.kind === 'headline-started')) {
    ledger.appendEvent({ shift: facts.shift, level: 'INFO', kind: 'headline-started', message: 'Writing the final headline.' });
    const controller = new AbortController();
    const timeout = setTimeout(() => { controller.abort(new Error('Headline time limit')); }, 120_000);
    try {
      const limit = new Promise<never>((_resolve, reject) => { controller.signal.addEventListener('abort', () => { reject(new Error('Headline time limit')); }, { once: true }); });
      result = await Promise.race([crew.writeHeadline(input, { signal: controller.signal }), limit]);
    } catch { result = { ...result, reason: 'The scribe did not finish; the plain headline is used.' }; }
    finally { clearTimeout(timeout); }
  }
  ledger.appendEvent({ shift: facts.shift, level: 'INFO', kind: 'headline', message: 'Final headline stored.', data: json(result) });
  ledger.closeItem(item.key, 'not_checked', 'Final headline completed.');
}
export async function postReport(tools: Pick<Tools, 'durable' | 'log'>, config: Pick<Config, 'reportWebhookUrl'>,
  facts: ReportFacts, reportPath: string, fetcher: typeof fetch = fetch): Promise<void> {
  if (!config.reportWebhookUrl || !facts.ended) return;
  const ledger = tools.durable.ledger;
  if (ledger.events().some(event => event.shift === facts.shift && event.kind === 'webhook-attempted')) return;
  // Claim before sending: a lost response must not cause a duplicate on resume.
  ledger.appendEvent({ shift: facts.shift, level: 'INFO', kind: 'webhook-attempted', message: 'Sending the final report notification.' });
  try {
    const result = await fetcher(config.reportWebhookUrl, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: `${facts.headline}. ${facts.sentence}`,
        counts: summarize(facts).outcomes, reportPath }) });
    if (!result.ok) throw new Error('Notification refused');
    await result.body?.cancel();
    ledger.appendEvent({ shift: facts.shift, level: 'INFO', kind: 'webhook-sent', message: 'Report notification sent.' });
  } catch {
    tools.log.append({ shift: facts.shift, sequence: 0, time: new Date().toISOString(), data: null,
      level: 'WARN', kind: 'webhook-failed', message: 'Report notification failed; read the reports in runs.' });
  }
}
export function nightReporter(paths: Locations, tools: Tools): (shift: Shift) => Promise<void> {
  return async shift => {
    await traceFiles(tools, shift.id);
    const collect = () => collectFacts({ ledger: tools.durable.ledger, journal: tools.durable.journal, evidence: tools.evidence,
      git: tools.hub.git, redact: tools.redact, shift: shift.id, repo: tools.target.repo, lessonsFile: join(paths.state, 'lessons.sqlite') });
    let facts = await collect();
    if (facts.ended) { await finalHeadline(tools, facts); facts = await collect(); }
    const files = await writeReports(facts, join(paths.cwd, 'runs'));
    if (facts.ended && !tools.durable.ledger.events(0, { shift: shift.id, kind: 'final-report', last: true }).length) {
      tools.durable.ledger.appendEvent({ shift: shift.id, kind: 'final-report', level: 'INFO', message: 'Final report written.' });
    }
    await postReport(tools, tools.config, facts, files.markdown);
  };
}
