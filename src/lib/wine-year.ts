/** The same limits as the edit form: old bottles exist, but the year 224 is a typing mistake. */
export const OLDEST_YEAR = 1700;

/** True for an empty field too: not every wine has a year. */
export function isPossibleYear(value: string | number | null | undefined, now = new Date()): boolean {
  const text = String(value ?? "").trim();
  if (!text) return true;
  const year = Number(text);
  return Number.isInteger(year) && year >= OLDEST_YEAR && year <= now.getFullYear() + 1;
}
