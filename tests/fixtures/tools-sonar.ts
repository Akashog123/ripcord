const details = {
  metric: 'quality_gate_details',
  value: JSON.stringify({ level: 'ERROR', conditions: [
    { metric: 'new_coverage', op: 'LT', level: 'ERROR', actual: '', error: '80', period: 1 },
  ] }),
};
const status = { metric: 'alert_status', value: 'ERROR' };

export const liveMeasures = { component: { measures: [status, details,
  { metric: 'new_lines', periods: [{ index: 1, value: '162' }] },
] } };
export const legacyMeasures = { component: { measures: [status, details,
  { metric: 'new_lines', period: { value: '12' } },
] } };
export const noNewLines = { component: { measures: [status, details] } };
export const bothPeriods = { component: { measures: [status, details,
  { metric: 'new_lines', periods: [{ index: 1, value: '162' }, { index: 2, value: '999' }], period: { value: '12' } },
] } };
export const emptyPeriods = { component: { measures: [status, details,
  { metric: 'new_lines', periods: [], period: { value: '12' } },
] } };
