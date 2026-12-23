import { partsGivenBy, type MarksPart, type MarksPlan, type PartMarks } from "@edulink/contracts";
import { entriesAgree } from "./exam-cell-rules";

/**
 * TYPING MARKS PART BY PART (24 December 2026), for a course that has a table of its own: what one row of ExamMark holds
 * of each examination part, one person's entry of one part, and what the whole row then says. The mark sheet, the
 * entry, the import and the session's progress all ask here. No database, so a suite can hold each rule by hand.
 */
export type PartTyped = PartMarks[string];
type Entry = { milli: number | null; absent: boolean };
/** What is read of a mark's row. `parts` is its partsJson, null in a row written before the course had a table. */
export type TypedRow = {
  parts: PartMarks | null;
  matched: boolean;
  externalMilli: number | null;
  absent: boolean;
  graceMilli: number;
  entry1Milli: number | null;
  entry1Absent: boolean;
  entry1ByUserId: string | null;
  entry1At: Date | null;
  entry2Milli: number | null;
  entry2Absent: boolean;
  entry2ByUserId: string | null;
  entry2At: Date | null;
  updatedAt: Date;
};

export const examParts = (plan: MarksPlan): MarksPart[] => partsGivenBy(plan, "EXAMINATION");
export const partNames = (parts: readonly Pick<MarksPart, "name">[]): string => parts.map((p) => p.name).join(", ");

/** The marks of a row by part. One typed before the course had a table is its one examination part's; where there are several it says nothing of any. */
export function typedParts(plan: MarksPlan, row: TypedRow | null | undefined): PartMarks {
  if (!row) return {};
  if (row.parts) return row.parts;
  const [only, more] = examParts(plan);
  if (!only || more) return {};
  const entry = (by: string | null, milli: number | null, absent: boolean, at: Date | null) => (by ? { milli, absent, byUserId: by, at: (at ?? row.updatedAt).toISOString() } : null);
  return {
    [only.key]: {
      entry1: entry(row.entry1ByUserId, row.entry1Milli, row.entry1Absent, row.entry1At),
      entry2: entry(row.entry2ByUserId, row.entry2Milli, row.entry2Absent, row.entry2At),
      milli: row.matched ? row.externalMilli : null,
      absent: row.matched && row.absent,
      matched: row.matched,
      graceMilli: row.graceMilli,
    },
  };
}

/**
 * One person's entry of one part: the first person's is entry one, a second person's entry two, and either corrects
 * their own. The part stands only where two people agree. Null: two others have typed it already.
 */
export function typePart(part: PartTyped | undefined, e: Entry, by: string, at: Date): PartTyped | null {
  const mine = { ...e, byUserId: by, at: at.toISOString() };
  let entry1 = part?.entry1 ?? null;
  let entry2 = part?.entry2 ?? null;
  if (!entry1 || entry1.byUserId === by) entry1 = mine;
  else if (!entry2 || entry2.byUserId === by) entry2 = mine;
  else return null;
  const matched = Boolean(entry1 && entry2 && entriesAgree(entry1, entry2));
  return { entry1, entry2, milli: matched && !e.absent ? e.milli : null, absent: matched && e.absent, matched, graceMilli: part?.graceMilli ?? 0 };
}

/**
 * What the row says of the parts sat now (`sit`, their keys): it stands only when every one of them does, and then its
 * external is their sum. Absent means absent in all of them; absent in one, the others still count. A carried mark is
 * no part of the sum: it is read from the result it was won in.
 */
export function rowOf(parts: PartMarks, sit: readonly string[]): { matched: boolean; externalMilli: number | null; absent: boolean } {
  const matched = sit.every((k) => parts[k]?.matched);
  const sat = matched ? sit.map((k) => parts[k]!) : [];
  const got = sat.filter((p) => !p.absent && p.milli !== null);
  return { matched, externalMilli: got.length ? got.reduce((a, p) => a + p.milli!, 0) : null, absent: sat.length > 0 && sat.every((p) => p.absent) };
}

/** How many of the parts sat now stand, and in how many two people typed differently: progress counts parts, not students. */
export function partsCounted(parts: PartMarks, sit: readonly string[]): { matched: number; mismatched: number } {
  const of = sit.map((k) => parts[k]);
  return { matched: of.filter((p) => p?.matched).length, mismatched: of.filter((p) => p && !p.matched && p.entry1 && p.entry2).length };
}
