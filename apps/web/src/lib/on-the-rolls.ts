import "server-only";
import { db } from "./db";
import { dateKeyInZone } from "./dates";
import { teacherLeftOutReasonSchema, TEACHERS_COUNTED_KIND, type TeacherLeftOutReason } from "@edulink/contracts";

/**
 * WHO WAS ON THE ROLLS AND WHO WAS ON THE STAFF, IN A YEAR OR ON A DAY: the one place every return and every
 * accreditation figure asks, so that a return for a past year counts that year's people and two returns for one year
 * count the same ones. Days are the college's own ("YYYY-MM-DD" in its time zone).
 *
 * A STUDENT is on the rolls from the admission date on the record, else from June of the year of entry, until the
 * leaving day. The day the account was made is read only where neither is recorded, and the return then says how many.
 * A graduate is on no later year's rolls, though the office writes the leaving day when the results come in.
 * A TEACHER is on the staff from the joining date on the faculty record, else on the office's staff record, until the
 * leaving day. One with no joining date counts in every year up to it (R-22, decided 5 October 2026: a college that
 * moved in has every account made on one day), and the return says how many.
 */
export type Span = { from: string; to: string };

export const yearSpan = (year: number): Span => ({ from: `${year}-06-01`, to: `${year + 1}-05-31` });
export const daySpan = (day: string): Span => ({ from: day, to: day });
/** The day a year's staff are counted for the higher-education survey: 31 December, or today while that is still ahead. */
export const staffDay = (year: number, today: string): string => (today < `${year}-12-31` ? today : `${year}-12-31`);
const academicYearOf = (day: string) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 6 ? 1 : 0);

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export async function collegeZone(schoolId: string): Promise<string> {
  return (await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata";
}

/**
 * Each year's teaching session and its odd semester, from the terms the college keeps: the session runs from the day
 * the first term begins to the end of May, the odd semester to the day that term ends. With no term kept for a year,
 * June to May and June to November.
 */
export async function sessionsOf(schoolId: string, years: readonly number[]): Promise<Map<number, { session: Span; odd: Span; even: Span }>> {
  const terms = years.length ? await db.academicTerm.findMany({ where: { schoolId, startsOn: { gte: `${Math.min(...years)}-06-01`, lte: `${Math.max(...years) + 1}-05-31` } }, select: { startsOn: true, endsOn: true } }) : [];
  return new Map(
    years.map((y) => {
      const odd = terms.filter((t) => t.startsOn >= `${y}-06-01` && t.startsOn <= `${y}-10-31`);
      const from = odd.length ? odd.map((t) => t.startsOn).sort()[0]! : `${y}-06-01`;
      const to = odd.length ? odd.map((t) => t.endsOn).sort().at(-1)! : `${y}-11-30`;
      // The even semester begins with its own term, else the day after the odd one ends: somebody whose contract ended
      // with the odd semester was not here for it.
      const even = terms.map((t) => t.startsOn).filter((d) => d > to && d <= `${y + 1}-05-31`).sort()[0] ?? nextDay(to);
      return [y, { session: { from, to: `${y + 1}-05-31` }, odd: { from, to }, even: { from: even, to: `${y + 1}-05-31` } }];
    }),
  );
}

/* -------------------------------------------------------------------------- */
/* Students                                                                    */
/* -------------------------------------------------------------------------- */

export type RollStudent = {
  id: string;
  /** The first day on the rolls, and whether the record gives it (false: only the day the account was made). */
  joined: string;
  joinedKnown: boolean;
  left: string | null;
  gender: string | null;
  /** The admission was cancelled, or the seat was closed with no leaving day: the record cannot place the student in a year. */
  cancelled: boolean;
  closedWithNoDay: boolean;
  /** The last day of the last year studied, for one who graduated; null for everybody else. */
  graduatedBy: string | null;
  /** `heldIn` is the academic year the seat's year of study belongs to, where its division names it. */
  seat: { programmeId: string; entryYear: number; yearOfStudy: number; durationYears: number; level: string; heldIn: number | null } | null;
};

/**
 * A graduate whose leaving day falls between June and November left when the results of the year before came in: that
 * year is the last one studied, also for one who entered in the second year or took a year longer than the course.
 */
const leftWithResults = (left: string | null) => left !== null && left.slice(5, 7) >= "06" && left.slice(5, 7) <= "11";

/** The last day a completed graduate studied, by the day the office wrote the leaving: that day, or the 31 May before it for one who left with the results. */
export const lastDayStudied = (left: string): string => (leftWithResults(left) ? `${academicYearOf(left)}-05-31` : left);

/** `only`: the students asked about, for a page that reads one of them. */
export async function rollOf(schoolId: string, zone: string, only?: readonly string[]): Promise<RollStudent[]> {
  const divisions = new Map((await db.division.findMany({ where: { schoolId }, select: { id: true, yearOfStudy: true, academicYear: true } })).map((d) => [d.id, d]));
  const rows = await db.membership.findMany({
    where: { schoolId, role: "STUDENT", ...(only ? { id: { in: [...only] } } : {}) },
    select: {
      id: true,
      joinedAt: true,
      leftAt: true,
      pupilRecord: { select: { admissionDate: true, yearOfEntry: true, gender: true } },
      academicSeat: { select: { programmeId: true, entryYear: true, yearOfStudy: true, divisionId: true, status: true, programme: { select: { durationYears: true, level: true } } } },
      programmeEnrolments: { select: { programmeId: true, yearOfEntry: true, status: true } },
    },
  });
  return rows.map((m) => {
    const seat = m.academicSeat;
    const enrolment = m.programmeEnrolments.find((e) => e.programmeId === seat?.programmeId) ?? (seat ? undefined : (m.programmeEnrolments.find((e) => e.status !== "CANCELLED") ?? m.programmeEnrolments[0]));
    const entry = seat?.entryYear ?? m.pupilRecord?.yearOfEntry ?? enrolment?.yearOfEntry ?? null;
    let admitted = m.pupilRecord?.admissionDate?.toISOString().slice(0, 10) ?? null;
    // Admitted in the spring for the year that begins in June: on the rolls from June.
    if (admitted && entry && admitted >= `${entry}-01-01` && admitted < `${entry}-06-01`) admitted = `${entry}-06-01`;
    const joined = admitted ?? (entry ? `${entry}-06-01` : null);
    const left = m.leftAt ? dateKeyInZone(m.leftAt, zone) : null;
    const division = seat?.divisionId ? divisions.get(seat.divisionId) : undefined;
    return {
      id: m.id,
      joined: joined ?? dateKeyInZone(m.joinedAt, zone),
      joinedKnown: joined !== null,
      left,
      gender: m.pupilRecord?.gender ?? null,
      cancelled: enrolment?.status === "CANCELLED",
      closedWithNoDay: !!seat && seat.status !== "ACTIVE" && !left,
      graduatedBy: seat && enrolment?.status === "COMPLETED" ? (leftWithResults(left) ? lastDayStudied(left!) : `${seat.entryYear + seat.programme.durationYears}-05-31`) : null,
      seat: seat ? { programmeId: seat.programmeId, entryYear: seat.entryYear, yearOfStudy: seat.yearOfStudy, durationYears: seat.programme.durationYears, level: seat.programme.level, heldIn: division && division.yearOfStudy === seat.yearOfStudy ? Number(division.academicYear.slice(0, 4)) || null : null } : null,
    };
  });
}

export function onRolls(s: RollStudent, span: Span): boolean {
  if (s.cancelled || s.closedWithNoDay) return false;
  if (s.joined > span.to || (s.left !== null && s.left < span.from)) return false;
  return s.graduatedBy === null || s.graduatedBy >= span.from;
}

/**
 * The year of study a seated student was in during a year. The seat holds only today's (or, for one who left, the
 * last), so an earlier year is worked out from the year of entry. A seat ahead of that is a student admitted straight
 * to a later year, who is counted back from the seat and the year the seat belongs to; one behind it is a year repeated or a seat not moved up, and
 * `sure` is then false for the return to say so.
 */
export function yearOfStudyIn(s: RollStudent, year: number, today: string): { year: number; sure: boolean } {
  const seat = s.seat!;
  const until = academicYearOf(s.left && s.left < today ? s.left : today);
  if (year >= until) return { year: seat.yearOfStudy, sure: true };
  const last = Math.min(until, seat.heldIn ?? (s.graduatedBy && leftWithResults(s.left) ? until - 1 : until));
  // A seat not moved up since its division's year: a year on for each year since.
  if (year >= last) return { year: Math.min(seat.durationYears, seat.yearOfStudy + (year - last)), sure: year === last || seat.yearOfStudy === seat.durationYears };
  const byEntry = last - seat.entryYear + 1;
  const ahead = seat.yearOfStudy > byEntry;
  const then = ahead ? seat.yearOfStudy - (last - year) : year - seat.entryYear + 1;
  return { year: Math.max(1, Math.min(seat.durationYears, then)), sure: ahead || seat.yearOfStudy === Math.min(seat.durationYears, byEntry) };
}

/* -------------------------------------------------------------------------- */
/* Staff                                                                       */
/* -------------------------------------------------------------------------- */

type Place = { role: string; joined: string | null; left: string | null; active: boolean; pausedFrom: string | null };
export type StaffPerson = {
  /** The membership the faculty record hangs on, else the first; `ids` are every place the person holds here. */
  id: string;
  ids: string[];
  userId: string;
  name: string;
  role: string;
  /** The joining date on record; null when neither record gives one. `since` then falls back to the day the account was made. */
  joined: string | null;
  since: string;
  left: string | null;
  places: Place[];
  hasRecord: boolean;
  designation: string | null;
  qualification: string | null;
  netSetQualified: boolean;
  experienceBeforeYears: number;
  departmentId: string | null;
  /** The appointment on the faculty record, or PART_TIME where the office's staff record says so. */
  appointment: string | null;
  gender: string | null;
};

const SENIOR = ["PRINCIPAL", "HOD", "FACULTY"];
const rank = (role: string) => (SENIOR.includes(role) ? SENIOR.indexOf(role) : SENIOR.length);

/** The places whose holders stand in the national survey's list of teachers; everybody else on the staff has a group there. */
export const TEACHERS_LIST_ROLES: readonly string[] = SENIOR;

/** Everybody who holds or held one of these places at the college, each PERSON once however many places they hold. */
export async function staffOf(schoolId: string, roles: readonly string[], zone: string): Promise<StaffPerson[]> {
  const rows = await db.membership.findMany({
    where: { schoolId, role: { in: [...roles] } },
    orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
    select: { id: true, userId: true, role: true, status: true, joinedAt: true, leftAt: true, suspendedAt: true, user: { select: { name: true } }, facultyRecord: { select: { designation: true, appointment: true, highestQualification: true, netSetQualified: true, experienceBeforeYears: true, joinedOn: true, departmentId: true } }, staffRecord: { select: { joinedOn: true, appointmentType: true, gender: true } } },
  });
  const byUser = new Map<string, typeof rows>();
  for (const r of rows) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
  return [...byUser.values()].map((all) => {
    const mine = [...all].sort((a, b) => rank(a.role) - rank(b.role));
    const main = mine.find((m) => m.facultyRecord) ?? mine[0]!;
    const rec = main.facultyRecord;
    const joinedOf = (m: (typeof rows)[number]) => m.facultyRecord?.joinedOn ?? m.staffRecord?.joinedOn?.toISOString().slice(0, 10) ?? null;
    const joined = mine.map(joinedOf).filter((x): x is string => x !== null).sort()[0] ?? null;
    const places = mine.map((m) => ({ role: m.role, joined: joinedOf(m) ?? joined, left: m.leftAt ? dateKeyInZone(m.leftAt, zone) : null, active: m.status === "ACTIVE", pausedFrom: m.status === "SUSPENDED" && m.suspendedAt ? dateKeyInZone(m.suspendedAt, zone) : null }));
    const partTime = mine.some((m) => m.staffRecord?.appointmentType === "PART_TIME");
    return {
      id: main.id,
      ids: mine.map((m) => m.id),
      userId: main.userId,
      name: main.user.name,
      role: mine[0]!.role,
      joined,
      since: joined ?? mine.map((m) => dateKeyInZone(m.joinedAt, zone)).sort()[0]!,
      left: places.some((p) => p.left === null) ? null : places.map((p) => p.left!).sort().at(-1)!,
      places,
      hasRecord: !!rec,
      designation: rec?.designation ?? null,
      qualification: rec?.highestQualification ?? null,
      netSetQualified: rec?.netSetQualified ?? false,
      experienceBeforeYears: rec?.experienceBeforeYears ?? 0,
      departmentId: rec?.departmentId ?? null,
      appointment: rec?.appointment !== "VISITING" && partTime ? "PART_TIME" : (rec?.appointment ?? null),
      gender: mine.map((m) => m.staffRecord?.gender ?? null).find((g) => g !== null) ?? null,
    };
  });
}

const heldIn = (span: Span) => (x: Place): boolean => {
  if (x.joined !== null && x.joined > span.to) return false;
  if (x.left !== null) return x.left >= span.from;
  return x.active || (x.pausedFrom !== null && x.pausedFrom >= span.from);
};
export const onStaff = (p: StaffPerson, span: Span): boolean => p.places.some(heldIn(span));

/** Neither a visiting nor a part-time teacher. One with no record at all counts, and the return says how many. */
export const isFullTime = (p: Pick<StaffPerson, "appointment">) => p.appointment !== "VISITING" && p.appointment !== "PART_TIME";

/** Whom the college took off each year's count and why, by the membership it named (lib/teachers-counted.ts writes it). */
export type LeftOut = ReadonlyMap<string, TeacherLeftOutReason>;
export async function leftOutOf(schoolId: string, years: readonly number[]): Promise<Map<number, LeftOut>> {
  const rows = years.length ? await db.filingWorksheet.findMany({ where: { schoolId, kind: TEACHERS_COUNTED_KIND, departmentId: "", year: { in: [...years] } }, select: { year: true, itemsJson: true } }) : [];
  return new Map(rows.map((r) => [r.year, readLeftOut(r.itemsJson)]));
}
export function readLeftOut(itemsJson: string): Map<string, TeacherLeftOutReason> {
  try {
    return new Map(Object.entries(JSON.parse(itemsJson) as Record<string, unknown>).flatMap(([id, why]) => { const reason = teacherLeftOutReasonSchema.safeParse(why); return reason.success ? [[id, reason.data] as const] : []; }));
  } catch {
    return new Map();
  }
}
/** By every place the person holds, as a head of department made later is still the teacher who was taken off. */
export const leftOutReason = (p: Pick<StaffPerson, "ids">, off: LeftOut | undefined): TeacherLeftOutReason | null => p.ids.map((i) => off?.get(i)).find((r) => r !== undefined) ?? null;

/**
 * THE TEACHERS OF A YEAR, for every accreditation figure (the owner, 22 December 2026: "Yes, and name them"): full-time
 * and on the staff at any time in the year, never by a count of days. The college takes off those it does not count.
 */
export const teachersOfYear = (people: readonly StaffPerson[], year: number): StaffPerson[] => people.filter((p) => isFullTime(p) && onStaff(p, yearSpan(year)));
export const countedTeachers = (people: readonly StaffPerson[], year: number, off: LeftOut | undefined): StaffPerson[] => teachersOfYear(people, year).filter((p) => leftOutReason(p, off) === null);

/**
 * The day a teacher joined and, where it falls in the year, the day they left; `part` when they came after the
 * teaching session began or left before the year ended. One with no joining day is not known to have come late.
 */
export function serviceIn(p: StaffPerson, year: number, session: Span): { joined: string | null; left: string | null; part: boolean } {
  const { to } = yearSpan(year);
  const held = p.places.filter(heldIn(yearSpan(year)));
  const joined = held.some((x) => x.joined === null) ? null : (held.map((x) => x.joined!).sort()[0] ?? null);
  const last = held.some((x) => x.left === null) ? null : (held.map((x) => x.left!).sort().at(-1) ?? null);
  const left = last !== null && last < to ? last : null;
  return { joined, left, part: left !== null || (joined !== null && joined > session.from) };
}

/** Years at the college up to a day, or to the leaving day if that came first. */
export function yearsHere(p: StaffPerson, upTo: Date): number {
  const end = p.left ? Math.min(upTo.getTime(), Date.parse(`${p.left}T00:00:00Z`)) : upTo.getTime();
  return Math.max(0, (end - Date.parse(`${p.since}T00:00:00Z`)) / (365.25 * 86_400_000));
}
