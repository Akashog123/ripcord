import { z } from 'zod';

export const gateStatus = z.enum(['OK', 'ERROR', 'WARN', 'NONE']);
export const analyses = z.object({ analyses: z.array(z.object({ key: z.string(), date: z.string() })) });
export const pullRequests = z.object({ pullRequests: z.array(z.object({ key: z.string(), commit: z.object({ sha: z.string() }).optional(), analysisDate: z.string().optional(), status: z.object({ qualityGateStatus: gateStatus }).optional() })) });
export const condition = z.object({ metric: z.string(), op: z.string(), level: gateStatus.optional(), actual: z.union([z.string(), z.number()]).optional(), error: z.union([z.string(), z.number()]).optional(), warning: z.union([z.string(), z.number()]).optional(), period: z.number().optional() });
export const gateDetails = z.object({ level: gateStatus, conditions: z.array(condition) });
export const measures = z.object({ component: z.object({ measures: z.array(z.object({ metric: z.string(), value: z.string().optional(), period: z.object({ value: z.string() }).optional(), periods: z.array(z.object({ index: z.number().int().optional(), value: z.string() })).optional() })) }) });
const quality = z.object({ softwareQuality: z.string(), severity: z.string() });
export const issue = z.object({ key: z.string(), rule: z.string(), message: z.string(), component: z.string(), line: z.number().int().positive().optional(), type: z.string().optional(), severity: z.string().optional(), impacts: z.array(quality).optional() }).refine(value => value.type !== undefined || (value.impacts?.length ?? 0) > 0, 'Issue must identify a type or quality');
export const issuePage = z.object({ total: z.number().int().nonnegative(), p: z.number().int().positive().optional(), ps: z.number().int().positive().optional(), issues: z.array(issue) });
export interface SonarIssue {
  key: string;
  rule: string;
  message: string;
  file: string;
  line?: number;
  type?: string;
  quality?: string;
  severity: string;
}
export function normalizeIssue(value: z.infer<typeof issue>, project: string): SonarIssue {
  const impact = value.impacts?.[0];
  const severity = value.severity ?? impact?.severity;
  if (!severity) throw new Error('SonarQube issue has no severity');
  return { key: value.key, rule: value.rule, message: value.message, file: value.component.startsWith(`${project}:`) ? value.component.slice(project.length + 1) : value.component,
    ...(value.line === undefined ? {} : { line: value.line }), ...(value.type === undefined ? {} : { type: value.type }),
    ...(impact === undefined ? {} : { quality: impact.softwareQuality }), severity };
}
