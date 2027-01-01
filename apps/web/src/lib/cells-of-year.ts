import "server-only";
import { dateKeyInZone } from "./dates";
import { db } from "./db";
import { readJsonArray } from "./json";
import type { Span } from "./on-the-rolls";

/**
 * WHICH COMMITTEES STOOD IN A YEAR AND WHO SAT ON THEM, one answer for the national survey (aishe-blocks.ts) and the
 * yearly report (aqar-part-a.ts), which ask the same college the same thing on two papers.
 */

type SeatDays = { joinedOn: string | null; termEndsOn: string | null; leftAt: Date | null; /** The account in the seat: whoever has left the college sits no longer, marked on the committee or not. */ member: { leftAt: Date | null } | null };
export const SEAT_DAYS = { joinedOn: true, termEndsOn: true, leftAt: true, member: { select: { leftAt: true } } } as const;

/** Whether a member's days meet the year. A day that was not written down shuts nobody out. */
export const satIn = (m: SeatDays, year: Span, zone: string): boolean =>
  (!m.joinedOn || m.joinedOn <= year.to) && (!m.termEndsOn || m.termEndsOn >= year.from) && [m.leftAt, m.member?.leftAt ?? null].every((d) => !d || dateKeyInZone(d, zone) >= year.from);

export type CellOfYear = { kind: string; orderedOn: string | null; /** The order, the entry here or a member's first day is no later than the year's end. */ known: boolean };

/**
 * The committees of these kinds that had members in the year. One with an order after the year's end did not stand in it;
 * where nothing says since when, it counts, and `known` is false. A committee kept before its members had rows of their own
 * has its old list of names, which says no days.
 */
export async function cellsOfYear(schoolId: string, kinds: readonly string[], year: Span, zone: string): Promise<CellOfYear[]> {
  const rows = await db.committee.findMany({ where: { schoolId, kind: { in: [...kinds] } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { kind: true, orderedOn: true, createdAt: true, membersJson: true, members: { select: SEAT_DAYS } } });
  return rows
    .map((r) => ({ ...r, sat: r.members.filter((m) => satIn(m, year, zone)) }))
    .filter((r) => (r.members.length ? r.sat.length > 0 : readJsonArray(r.membersJson).length > 0))
    .map((r) => ({ kind: r.kind, orderedOn: r.orderedOn, known: [r.orderedOn, dateKeyInZone(r.createdAt, zone), ...r.sat.map((m) => m.joinedOn)].some((d) => d !== null && d <= year.to) }))
    .filter((r) => r.known || r.orderedOn === null);
}

/** The day the quality cell was set up, by the first order among these; null where none has its day, or only one after the year's end, as an order that made a standing cell anew. */
export const firstOrder = (cells: readonly CellOfYear[], year: Span): string | null => cells.flatMap((c) => (c.kind === "IQAC" && c.orderedOn && c.orderedOn <= year.to ? [c.orderedOn] : [])).sort()[0] ?? null;
