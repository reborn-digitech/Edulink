import "server-only";
import { APPROVAL_BODIES, APPROVED_SEATS_KIND, givesSeatsFor, newestLetterFirst, SEAT_LETTER_KINDS, type ApprovalBody, type ApprovedSeatsYear, type SeatsFrom } from "@edulink/contracts";
import { db } from "./db";
import type { Translate } from "./i18n/dictionary";
import { readJson } from "./json";

/**
 * HOW MANY SEATS A PROGRAMME HAS IN A YEAR: the one answer for admission, every return and every accreditation figure.
 *
 * The letters on file (CollegeApproval) come first. Of each body that gives seats, the course's council, the State and the
 * university, the latest granted letter that covers the year and names the course speaks; the lowest of their numbers
 * governs. A letter that leaves a course out says nothing of it. The council's and the university's are named where they
 * are not on file; a State permission never is, as it is given for new courses and seats and not yearly, and a course
 * under the UGC has no council letter to miss.
 *
 * With no such letter it is the number typed (typedSeats). TWO NOUGHTS DIFFER: a typed 0 means that no limit was given,
 * and a 0 on a letter (`from` "letter") admits nobody. Seats the principal gives beyond the number (supernumerary) are
 * never part of it.
 *
 * A year before the programme's first (Programme.startYear) has no seats, whatever number is typed on it (`notBegun`),
 * unless a letter gives that year some.
 *
 * Nothing is copied back to the course: Programme.intake stays this year's typed number.
 */
export type ApprovedSeats = {
  seats: number;
  letter: string | null;
  letterOn: string | null;
  /** False: this year was not typed. */
  typed: boolean;
  /** Whether the number is a letter's or the one typed. */
  from: SeatsFrom;
  /** The letter on file that governs, and whose it is; null while the number is a typed one. */
  approvalId: string | null;
  body: ApprovalBody | null;
  /** The bodies whose letter for this year is expected and not on file. */
  missing: ApprovalBody[];
  /** Every body whose letter gives this year's seats, with its own number: the lowest of them is `seats`. */
  given: { body: ApprovalBody; seats: number; letter: string | null }[];
  /** The programme is first taught in a later year: `seats` is 0 and is no number typed. */
  notBegun?: true;
};
export type SeatsIn = (programme: { id: string; intake: number }, year: number) => ApprovedSeats;
type Kept = { seats: number; letter: string | null; letterOn: string | null };
type Client = Pick<typeof db, "filingWorksheet" | "programme">;

const rowsOf = (raw: string): Record<string, Kept> => Object.fromEntries(Object.entries(readJson<Record<string, Kept>>(raw, {})).filter(([, v]) => typeof v?.seats === "number"));

/**
 * THE NUMBERS TYPED, whatever the letters say: for the forms that change them and for approvedSeats. The office types a
 * year's seats with the approval letter that gave them (saveProgrammeIntake in academics.ts), kept a row a year in
 * FilingWorksheet, by programme. A year nobody typed reads the nearest year typed before it, else the first one after it,
 * else the one number the programme holds, which is always this year's: so a programme that grew keeps its old number.
 */
export async function typedSeats(schoolId: string, client: Pick<typeof db, "filingWorksheet"> = db): Promise<SeatsIn> {
  const rows = await client.filingWorksheet.findMany({ where: { schoolId, kind: APPROVED_SEATS_KIND }, orderBy: { year: "asc" }, select: { year: true, itemsJson: true } });
  const years = rows.map((r) => ({ year: r.year, of: rowsOf(r.itemsJson) }));
  const typedNumber = { from: "typed" as const, approvalId: null, body: null, missing: [], given: [] };
  return (programme, year) => {
    const typed = years.filter((y) => Object.hasOwn(y.of, programme.id));
    const near = typed.filter((y) => y.year <= year).at(-1) ?? typed[0];
    if (!near) return { seats: programme.intake, letter: null, letterOn: null, typed: false, ...typedNumber };
    const kept = near.of[programme.id]!;
    return near.year === year ? { ...kept, typed: true, ...typedNumber } : { seats: kept.seats, letter: null, letterOn: null, typed: false, ...typedNumber };
  };
}

export async function approvedSeats(schoolId: string, client: Client = db): Promise<SeatsIn> {
  const [typed, programmes] = await Promise.all([
    typedSeats(schoolId, client),
    client.programme.findMany({
      where: { schoolId },
      select: {
        id: true,
        regulator: true,
        startYear: true,
        approvedSeats: {
          where: { schoolId, approval: { state: "GRANTED", kind: { in: [...SEAT_LETTER_KINDS] } } },
          select: { seats: true, approval: { select: { id: true, kind: true, body: true, state: true, letterNumber: true, letterDate: true, fromSession: true, toSession: true, validUntil: true, appliedOn: true } } },
        },
      },
    }),
  ]);
  const of = new Map(programmes.map((p) => [p.id, { council: p.regulator, first: p.startYear, letters: p.approvedSeats.map((s) => ({ ...s.approval, seats: s.seats })).sort(newestLetterFirst) }]));
  return (programme, year) => {
    const { council, first, letters } = of.get(programme.id) ?? { council: "UGC", first: null, letters: [] };
    const here = letters.filter((l) => givesSeatsFor(l, year));
    const missing = [...(council === "UGC" ? [] : [council]), "UNIVERSITY"].filter((b): b is ApprovalBody => (APPROVAL_BODIES as readonly string[]).includes(b) && !here.some((l) => l.body === b));
    const latest = APPROVAL_BODIES.flatMap((body) => here.find((l): l is typeof l & { seats: number } => l.body === body && l.seats !== null) ?? []);
    if (!latest.length && first !== null && year < first) return { seats: 0, letter: null, letterOn: null, typed: false, from: "typed", approvalId: null, body: null, missing, given: [], notBegun: true };
    if (!latest.length) return { ...typed(programme, year), missing };
    const lowest = latest.reduce((low, l) => (l.seats < low.seats ? l : low));
    return { seats: lowest.seats, letter: lowest.letterNumber, letterOn: lowest.letterDate, typed: false, from: "letter", approvalId: lowest.id, body: lowest.body as ApprovalBody, missing, given: latest.map((l) => ({ body: l.body as ApprovalBody, seats: l.seats, letter: l.letterNumber })) };
  };
}

/** Whose letter it is, in words; a council goes by its own name. */
export function seatBodyWords(t: Translate, body: ApprovalBody): string {
  if (body === "UNIVERSITY") return t("academics.seatsBodyUniversity");
  if (body === "STATE") return t("academics.seatsBodyState");
  return body === "OTHER" ? t("academics.seatsBodyCouncil") : body;
}
/** The sentence that names the letters not on file for a session, after a space; empty where none is missing. */
export function lettersMissing(t: Translate, missing: readonly ApprovalBody[], year: number): string {
  return missing.length ? ` ${t("academics.seatsNotOnFile", { year: sessionWords(year), bodies: missing.map((b) => seatBodyWords(t, b)).join(", ") })}` : "";
}
export const sessionWords = (year: number): string => `${year}-${String((year + 1) % 100).padStart(2, "0")}`;

/** The one writer. In the caller's own tenant transaction, one college at a time: a year's row holds every programme's seats. */
export async function keepApprovedSeats(tx: typeof db, of: { schoolId: string; userId: string; programmeId: string }, years: readonly ApprovedSeatsYear[]): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`approved-seats:${of.schoolId}`}))`;
  for (const y of years) {
    const key = { schoolId: of.schoolId, kind: APPROVED_SEATS_KIND, year: y.year, departmentId: "" };
    const row = await tx.filingWorksheet.findUnique({ where: { schoolId_kind_year_departmentId: key }, select: { itemsJson: true } });
    const kept: Kept = { seats: y.seats, letter: y.letter, letterOn: y.letterOn };
    const itemsJson = JSON.stringify({ ...rowsOf(row?.itemsJson ?? "{}"), [of.programmeId]: kept });
    await tx.filingWorksheet.upsert({ where: { schoolId_kind_year_departmentId: key }, create: { ...key, itemsJson, updatedByUserId: of.userId }, update: { itemsJson, updatedByUserId: of.userId } });
  }
}
