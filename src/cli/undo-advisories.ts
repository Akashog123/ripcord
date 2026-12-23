import type { AdvisoryHistory } from '../changes/advisory-history.js';
import type { PublishedAdvisory } from '../github/github.js';
import type { Card } from '../report/types.js';
import { CommandError, terminalText, type Terminal } from './terminal.js';

export interface AdvisoryServices {
  advisoryHistory(): AdvisoryHistory;
  publishedAdvisories(): Promise<PublishedAdvisory[]>;
}

function publishedSince(advisories: PublishedAdvisory[], history: AdvisoryHistory): PublishedAdvisory[] {
  const ids = history.ids;
  return advisories.filter(advisory => advisory.withdrawn_at === null && (ids === null
    ? Date.parse(advisory.published_at) > Date.parse(history.started) : !ids.includes(advisory.ghsa_id)));
}

function uncheckedWarning(history: AdvisoryHistory, terminal: Terminal): boolean {
  if (!history.unchecked.length) return false;
  terminal.write('Could not be compared with the changes that night:');
  for (const id of history.unchecked) terminal.write(terminalText(id));
  return true;
}

async function liveWarning(services: AdvisoryServices, history: AdvisoryHistory, terminal: Terminal, missing: boolean): Promise<boolean> {
  let advisories: PublishedAdvisory[];
  try { advisories = await services.publishedAdvisories(); }
  catch { terminal.write('Published advisories: not known'); return true; }
  const added = publishedSince(advisories, history);
  if (!added.length) {
    if (!missing) terminal.write('Published advisories: none since that night');
    return false;
  }
  terminal.write('Published since that night:');
  for (const advisory of added) terminal.write(`${terminalText(advisory.ghsa_id)} ${terminalText(advisory.summary)}`);
  terminal.write('Check that this change did not fix one of them.');
  return true;
}

export async function checkUndoAdvisories(card: Card, yes: boolean, services: AdvisoryServices, terminal: Terminal): Promise<void> {
  const history = services.advisoryHistory();
  const missing = card.outcome === 'ready' && history.ids === null;
  if (missing) terminal.write('Published advisories: that night did not compare them with its changes');
  const unchecked = card.outcome === 'ready' && uncheckedWarning(history, terminal);
  const changed = await liveWarning(services, history, terminal, missing);
  if (card.outcome === 'ready' && yes && (missing || unchecked || changed)) {
    throw new CommandError('Advisories need review; run npx ripcord undo without --yes and type the change name in a terminal.', 3);
  }
}
