import "server-only";
import type { CollegeCategory } from "@edulink/contracts";
import { approvedSeats } from "../approval-seats";
import { isReservedSeat, isSeatKind, readSeatPlan, seatPlanLines } from "../category-seat";
import { todayKey } from "../dates";
import { db } from "../db";
import { readJson } from "../json";
import { factGroup, yearEnd } from "./context";

/**
 * THE SEATS AND WHO FILLED THEM, as NAAC counts them (manuals of 2023, metrics 2.1.1 and 2.1.2): the first-year intake
 * approved for each year, and the seats reserved by the government's rule. Left out above and below the line: a cancelled
 * admission, a student admitted straight to a later year, and a seat the principal gave beyond the limits.
 */

export type SeatYear = {
  year: number;
  approved: number;
  admitted: number;
  /** The reserved seats of the year's rounds; null where no round of the year has any. */
  setAside: number | null;
  /** The reserved seats filled, never more than were set aside. */
  filled: number;
  /** Of the `seats` given in the programmes those rounds cover, how many have no kind on record. */
  noKind: number;
  seats: number;
  /** `admitted`, by programme: the approvals register sets it beside the seats of the letters (24 Dec 2026). */
  byProgramme: ReadonlyMap<string, number>;
  /** Whether a programme's seats were the number typed, no approval letter giving them. */
  noLetter: boolean;
};

/** The groups of the old list that a State reserves for: a round saved before the kinds of seat has only these. */
const RESERVED_GROUPS: readonly CollegeCategory[] = ["SC", "ST", "OBC", "VJNT", "SBC", "EWS"];
const total = (xs: readonly number[]) => xs.reduce((a, x) => a + x, 0);

function reservedIn(round: { seatsJson: string; seatPlanJson: string | null }): number {
  const plan = readSeatPlan(round.seatPlanJson);
  if (plan) return total(seatPlanLines(plan).filter((l) => isReservedSeat(l.kind)).map((l) => l.seats));
  const seats = readJson<Record<string, number>>(round.seatsJson, {});
  return total(RESERVED_GROUPS.map((g) => Number(seats[g]) || 0));
}

/**
 * A ROUND'S TABLE IS THE YEAR'S TOTAL, for the college or for the programme it names (the admission's own seat check
 * reads it so), and every round of the year repeats it: the rounds of one programme are never added to each other, nor a
 * whole-college round to the programmes'. `covers` is null where the whole college is covered.
 */
function setAsideIn(rounds: readonly { programmeId: string | null; seatsJson: string; seatPlanJson: string | null }[]): { seats: number; covers: ReadonlySet<string> | null } {
  const of = new Map<string | null, number>();
  for (const r of rounds) of.set(r.programmeId, Math.max(of.get(r.programmeId) ?? 0, reservedIn(r)));
  const whole = of.get(null) ?? 0;
  const own = [...of].filter((e): e is [string, number] => e[0] !== null && e[1] > 0);
  const added = total(own.map(([, n]) => n));
  return whole >= added ? { seats: whole, covers: null } : { seats: added, covers: new Set(own.map(([p]) => p)) };
}

type Given = { year: number; programmeId: string; seatKind: string | null };

/** The admissions of the years to the first year of a programme, one row a student: what NAAC's figures and the teachers AICTE asks count alike. */
export async function admissionsOf(schoolId: string, years: readonly number[], zone: string): Promise<Given[]> {
  const within = { gte: Math.min(...years), lte: Math.max(...years) };
  const [students, divisions] = await Promise.all([
    db.membership.findMany({
      where: { schoolId, role: "STUDENT", OR: [{ academicSeat: { entryYear: within } }, { programmeEnrolments: { some: { yearOfEntry: within } } }] },
      select: {
        leftAt: true,
        academicSeat: { select: { programmeId: true, entryYear: true, yearOfStudy: true, divisionId: true } },
        programmeEnrolments: { select: { programmeId: true, yearOfEntry: true, status: true, seatKind: true } },
        collegeAdmission: { select: { programmeId: true, supernumeraryAt: true } },
      },
    }),
    db.division.findMany({ where: { schoolId }, select: { id: true, yearOfStudy: true, academicYear: true } }),
  ]);
  const divisionOf = new Map(divisions.map((d) => [d.id, d]));
  const today = todayKey(zone);
  const yearOf = (day: string) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 6 ? 1 : 0);

  return students.flatMap((s): Given[] => {
    const seat = s.academicSeat;
    // The seat's year of study belongs to the year its division names, else to this year or the one the student left in.
    const division = seat?.divisionId ? divisionOf.get(seat.divisionId) : undefined;
    const left = s.leftAt ? todayKey(zone, s.leftAt) : null;
    // A graduate closed with the results, June to November, studied last in the year before (as on-the-rolls.ts reads it).
    const withResults = left !== null && left.slice(5, 7) >= "06" && left.slice(5, 7) <= "11" && s.programmeEnrolments.some((e) => e.programmeId === seat?.programmeId && e.status === "COMPLETED");
    const last = left !== null && left < today ? yearOf(left) - (withResults ? 1 : 0) : yearOf(today);
    const held = (division && division.yearOfStudy === seat!.yearOfStudy && Number(division.academicYear.slice(0, 4))) || last;
    const enteredLater = (programmeId: string) => seat?.programmeId === programmeId && seat.yearOfStudy > Math.max(0, held - seat.entryYear) + 1;
    const beyond = (programmeId: string) => Boolean(s.collegeAdmission?.supernumeraryAt) && s.collegeAdmission!.programmeId === programmeId;
    const enrolments = s.programmeEnrolments.map((e) => ({ programmeId: e.programmeId, year: seat?.programmeId === e.programmeId ? seat.entryYear : e.yearOfEntry, seatKind: isSeatKind(e.seatKind) ? e.seatKind : null, cancelled: e.status === "CANCELLED" }));
    if (seat && !enrolments.some((e) => e.programmeId === seat.programmeId)) enrolments.unshift({ programmeId: seat.programmeId, year: seat.entryYear, seatKind: null, cancelled: false });
    // One admission a year for a student: one who moved to another programme counts in the programme of the seat.
    const mine = enrolments.filter((e) => !e.cancelled).sort((a, b) => Number(b.programmeId === seat?.programmeId) - Number(a.programmeId === seat?.programmeId));
    return mine.filter((e, i) => mine.findIndex((x) => x.year === e.year) === i && !enteredLater(e.programmeId) && !beyond(e.programmeId));
  });
}

/** Each year's seats and admissions. */
export async function seatYears(schoolId: string, years: readonly number[], zone: string): Promise<SeatYear[]> {
  if (!years.length) return [];
  const within = { gte: Math.min(...years), lte: Math.max(...years) };
  const [seatsIn, programmes, rounds, given] = await Promise.all([
    approvedSeats(schoolId),
    db.programme.findMany({ where: { schoolId }, select: { id: true, intake: true, archivedAt: true, startYear: true } }),
    db.admissionRound.findMany({ where: { schoolId, intakeYear: within }, select: { intakeYear: true, programmeId: true, seatsJson: true, seatPlanJson: true } }),
    admissionsOf(schoolId, years, zone),
  ]);

  return years.map((year) => {
    const here = given.filter((g) => g.year === year);
    const byProgramme = new Map<string, number>();
    for (const g of here) byProgramme.set(g.programmeId, (byProgramme.get(g.programmeId) ?? 0) + 1);
    // A programme closed since then, or first taught later, had its seats in the years it ran: those it was open to the end of, or admitted in. A letter that gives a year seats before the first one speaks for it.
    const ran = programmes.filter((p) => ((!p.archivedAt || p.archivedAt > yearEnd(year)) && ((p.startYear ?? year) <= year || seatsIn(p, year).from === "letter")) || here.some((g) => g.programmeId === p.id));
    const { seats: setAside, covers } = setAsideIn(rounds.filter((r) => r.intakeYear === year));
    const covered = here.filter((g) => !covers || covers.has(g.programmeId));
    const reserved = covered.filter((g) => isReservedSeat(g.seatKind)).length;
    const held = ran.map((p) => seatsIn(p, year));
    return { year, noLetter: held.some((s) => s.from === "typed" && s.seats > 0), approved: total(held.map((s) => s.seats)), admitted: here.length, setAside: setAside || null, filled: setAside ? Math.min(reserved, setAside) : reserved, noKind: covered.filter((g) => g.seatKind === null).length, seats: covered.length, byProgramme };
  });
}

export const seats = factGroup("seats", ["sanctionedSeats", "admitted", "reservedAdmitted", "reservedEarmarked"], async (c, { set, because }) => {
  const byYear = await seatYears(c.schoolId, c.begun, c.zone);
  const sum = (rows: readonly SeatYear[], of: (y: SeatYear) => number) => total(rows.map(of));
  set("sanctionedSeats", sum(byYear, (y) => y.approved) || null, { module: "ACADEMICS" });
  const noLetter = byYear.filter((y) => y.noLetter).length;
  if (noLetter) because("sanctionedSeats", `letters:${noLetter}`);
  set("admitted", c.programmes.length ? sum(byYear, (y) => y.admitted) : null, { module: "ACADEMICS" });

  // The two halves of one share are of the same years: those whose rounds have a seat table, or every year begun where
  // no round has one and the coordinator typed the window's total.
  const tabled = byYear.filter((y) => y.setAside !== null);
  const read = tabled.length ? tabled : byYear;
  const typed = tabled.length ? null : (c.entered.RESERVED_SEATS_EARMARKED?.value ?? null);
  const noKind = sum(read, (y) => y.noKind);
  const seatsGiven = sum(read, (y) => y.seats);
  const filled = sum(read, (y) => y.filled);
  set("reservedEarmarked", sum(tabled, (y) => y.setAside!) || null, { module: "ADMISSIONS" });
  set("reservedAdmitted", !seatsGiven || noKind ? null : typed === null ? filled : Math.min(filled, typed), { module: "ADMISSIONS" });
  // Part of the seats would give a share that is too low, so none is given until the kind of every seat is on record.
  if (noKind) because("reservedAdmitted", `seats:${noKind}/${seatsGiven}`);
});
