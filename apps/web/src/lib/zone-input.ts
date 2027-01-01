import { dateKeyInZone, isDateKey, zonedStartOfDay } from "./dates";

/** An instant as a `datetime-local` box of the college's own clock holds it: "2027-03-10T10:30"; "" for none. */
export function localInputOf(iso: string | null, timeZone: string): string {
  if (!iso) return "";
  const at = new Date(iso);
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
  return `${dateKeyInZone(at, timeZone)}T${clock}`;
}

/** What such a box holds, read on the college's clock and never the server's; null for what is no time. */
export function instantOfLocal(value: string, timeZone: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value.trim());
  if (!match || !isDateKey(match[1]!) || Number(match[2]) > 23 || Number(match[3]) > 59) return null;
  const guess = new Date(zonedStartOfDay(match[1]!, timeZone).getTime() + (Number(match[2]) * 60 + Number(match[3])) * 60_000);
  // On a day the clocks change, midnight and the typed hour stand an hour apart from what the sum says.
  const off = Date.parse(`${value.trim().slice(0, 16)}:00Z`) - Date.parse(`${localInputOf(guess.toISOString(), timeZone)}:00Z`);
  return new Date(guess.getTime() + off).toISOString();
}
