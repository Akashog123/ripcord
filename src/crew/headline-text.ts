export function waitingHeadline(ready: number, hard = 0): string {
  if (ready === 0) return 'No rollback was ready this night';
  if (ready === 1) return '1 tested rollback is waiting' + (hard > 0 ? ', and Git could not do it alone' : '');
  return `${String(ready)} tested rollbacks are waiting` + (hard > 0 ? `, ${String(hard)} of them beyond what Git can undo` : '');
}
