import type { PublishedAdvisory } from '../../src/github/github.js';
import type { Change } from '../../src/changes/history.js';
import { readyFacts } from './pipeline-data.js';

export function advisory(index = 1, fields: Partial<PublishedAdvisory> = {}): PublishedAdvisory {
  return { ghsa_id: `GHSA-aaaa-bbbb-${String(index).padStart(4, '0')}`, cve_id: null,
    summary: 'Reject malformed URLs', description: 'Reject malformed URLs before custom 404 handlers.',
    published_at: '2030-01-01T12:00:00Z', withdrawn_at: null, ...fields };
}
export function advisoryChange(index = 1, fields: Partial<Change> = {}): Change {
  return { ...readyFacts().change, name: `c-${String(index).padStart(10, '0')}`, pr: 7000 + index,
    date: '2029-12-31T12:00:00Z', flaw: null, flawFrom: null, ...fields };
}
export const advisoryDiff = 'diff --git a/lib/router.js b/lib/router.js\n--- a/lib/router.js\n+++ b/lib/router.js\n@@ -1 +1 @@\n-const url = request.url;\n+const url = validateUrl(request.url);\n';
