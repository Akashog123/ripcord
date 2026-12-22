export function countText(count: number, singular: string, plural = singular + 's', format: (count: number) => string = String): string {
  return `${format(count)} ${count === 1 ? singular : plural}`;
}
