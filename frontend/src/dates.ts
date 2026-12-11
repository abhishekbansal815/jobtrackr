/**
 * Today as "YYYY-MM-DD" in the browser's own timezone, not UTC. Using
 * toISOString() directly would give yesterday's date for anyone east of
 * Greenwich late in the evening.
 */
export function todayLocal(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** Whole days from today to an ISO day; negative means it has already passed. */
export function daysUntil(isoDay: string, from: string = todayLocal()): number {
  return Math.round((Date.parse(`${isoDay}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** "today", "tomorrow", "in 3 days", "2 days ago" — for a follow-up due date. */
export function dueLabel(isoDay: string, from?: string): string {
  const n = daysUntil(isoDay, from);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}
