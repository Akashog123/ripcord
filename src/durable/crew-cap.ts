export function crewCapReason(usd?: number): string {
  return 'One question to the crew would have cost more than its cap' + (usd === undefined ? '' : ` of $${usd.toFixed(2)}`);
}

export function isCrewCapReason(text: string): boolean {
  return /(?:crew call exceeded its reservation|request to the crew costs more than the money set aside for one call|one question to the crew would have cost more than its cap)/iu.test(text);
}
