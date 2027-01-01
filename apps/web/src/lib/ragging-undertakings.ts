import "server-only";
import {
  COLLEGE_KINDS,
  UNDERTAKING_FIRST_YEAR,
  UNDERTAKING_REMIND_DAYS,
  UNDERTAKINGS_A_PAGE,
  type MyUndertakings,
  type UndertakingAsk,
  type UndertakingPart,
  type UndertakingRow,
  type Undertakings,
  type UndertakingSave,
  type UndertakingsPaper,
  type UndertakingsQuery,
  type UndertakingsReminded,
  type UndertakingState,
} from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { collegeDesk, nameOf } from "./college-office";
import { addDaysToKey, dateKeyInZone, todayKey } from "./dates";
import { notify } from "./notify";
import { lastSemester } from "./programme-facts";
import { collegeZone, onRolls, rollOf, sessionsOf, yearOfStudyIn, yearSpan, type RollStudent } from "./on-the-rolls";
import { guardiansToTell, parentMaySee } from "./student-consent";
import { forSchool } from "./tenant-context";
import type { Role } from "./constants";
import type { ActiveContext } from "./session";

/**
 * THE ANTI-RAGGING UNDERTAKINGS, YEAR BY YEAR (29 December 2026; UGC's ragging regulations of 2009, 6.1): who of a year's rolls
 * has given them and who has not. The office records the days; the undertaking itself is the national portal's or the paper.
 * It hangs on no module, as every college is asked.
 *
 * Two facts are read where they are kept and never copied: the days recorded at admission answer for the first year, and a
 * bed in the hostel's register says that the student lives there, whatever was typed here before the bed was given.
 *
 * Whoever only waits for the results of the last semester is not asked for the new year's (awaitingResults).
 */
const READERS: readonly Role[] = ["ADMIN", "PRINCIPAL"];
const WRITERS: readonly Role[] = ["ADMIN"];
type Tx = typeof db;

const academicYear = (day: string) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 6 ? 1 : 0);
const NOT_YET = "none";

type Stored = { studentOn: string | null; parentOn: string | null; how: string | null; portalRef: string | null; livesWhere: string | null; lodgingOn: string | null; updatedAt: Date };
const SELECT = { studentMembershipId: true, year: true, studentOn: true, parentOn: true, how: true, portalRef: true, livesWhere: true, lodgingOn: true, updatedAt: true } as const;
type Admission = { studentOn: string | null; parentOn: string | null };

/** The state of one student's year, and what is missing of it: of somebody who only waits for results, nothing. */
export function stateOf(year: number, row: Stored | undefined, admission: Admission | undefined, bed: boolean, awaits = false): UndertakingState {
  const studentOn = row?.studentOn ?? admission?.studentOn ?? null;
  const parentOn = row?.parentOn ?? admission?.parentOn ?? null;
  const livesWhere = bed ? "HOSTEL" : ((row?.livesWhere ?? null) as UndertakingState["livesWhere"]);
  const lodgingOn = row?.lodgingOn ?? null;
  const further = livesWhere === "HOSTEL" || livesWhere === "LODGING";
  const missing: UndertakingPart[] = awaits ? [] : [...(studentOn ? [] : ["STUDENT" as const]), ...(parentOn ? [] : ["PARENT" as const]), ...(further && !lodgingOn ? ["LODGING" as const] : [])];
  return { year, studentOn, parentOn, how: (row?.how ?? null) as UndertakingState["how"], portalRef: row?.portalRef ?? null, livesWhere, lodgingOn, missing, fromAdmission: Boolean((!row?.studentOn && admission?.studentOn) || (!row?.parentOn && admission?.parentOn)), fromHostel: bed, ...(awaits ? { awaitsResults: true } : {}) };
}

/**
 * Who only waits for the last semester's results in this year, as of a day: a seat in the programme's last semester, its
 * courses registered in a term that began in an earlier year and has ended, and no course registered in this one. A student
 * who registers again, for a paper to repeat, stays and is asked. Where the college keeps no registrations nobody can be
 * known to be done, and all are asked.
 */
async function awaitingResults(schoolId: string, year: number, day: string, ids: readonly string[] | null, client: Tx): Promise<Set<string>> {
  const { from, to } = yearSpan(year);
  const seats = (await client.studentProgramme.findMany({ where: { schoolId, status: "ACTIVE", ...(ids ? { studentMembershipId: { in: [...ids] } } : {}) }, select: { studentMembershipId: true, semester: true, programmeId: true, programme: { select: { months: true, durationYears: true } } } })).filter((s) => s.semester >= lastSemester(s.programme));
  if (seats.length === 0) return new Set();
  const theirs = { schoolId, status: "REGISTERED", studentMembershipId: { in: seats.map((s) => s.studentMembershipId) } };
  const [stays, done] = await Promise.all([
    client.courseRegistration.findMany({ where: { ...theirs, term: { startsOn: { gte: from, lte: to } } }, distinct: ["studentMembershipId"], select: { studentMembershipId: true } }),
    client.courseRegistration.findMany({
      where: { ...theirs, term: { startsOn: { lt: from }, endsOn: { lt: day } }, offering: { course: { semester: { in: [...new Set(seats.map((s) => lastSemester(s.programme)))] } } } },
      select: { studentMembershipId: true, offering: { select: { course: { select: { semester: true, scheme: { select: { programmeId: true } } } } } } },
    }),
  ]);
  const again = new Set(stays.map((r) => r.studentMembershipId));
  const finished = new Set(done.map((r) => `${r.studentMembershipId}:${r.offering.course.scheme.programmeId}:${r.offering.course.semester}`));
  return new Set(seats.filter((s) => !again.has(s.studentMembershipId) && finished.has(`${s.studentMembershipId}:${s.programmeId}:${lastSemester(s.programme)}`)).map((s) => s.studentMembershipId));
}

/** What the college's records say of these students for a year. `ids` null: of all of them. */
async function recordsOf(schoolId: string, zone: string, year: number, today: string, ids: readonly string[] | null, client: Tx = db) {
  const { to } = yearSpan(year);
  // A year that is over is read as it ended.
  const day = today < to ? today : to;
  const who = ids ? { in: [...ids] } : undefined;
  const [rows, admissions, beds, awaiting] = await Promise.all([
    client.raggingUndertaking.findMany({ where: { schoolId, year, ...(who ? { studentMembershipId: who } : {}) }, select: SELECT }),
    client.collegeApplication.findMany({ where: { schoolId, admittedMembershipId: who ?? { not: null }, round: { intakeYear: year } }, select: { admittedMembershipId: true, antiRaggingStudentAt: true, antiRaggingParentAt: true } }),
    // The boarders of a day, as the higher-education survey counts them (aishe-blocks.ts).
    client.hostelAllotment.findMany({ where: { schoolId, ...(who ? { membershipId: who } : {}), fromDate: { lte: day }, OR: [{ toDate: null }, { toDate: { gt: day } }], expulsions: { none: { status: "APPROVED", effectiveOn: { lte: day } } } }, select: { membershipId: true } }),
    awaitingResults(schoolId, year, day, ids, client),
  ]);
  const dayOf = (at: Date | null) => (at ? dateKeyInZone(at, zone) : null);
  const stored = new Map(rows.map((r) => [r.studentMembershipId, r]));
  const admitted = new Map(admissions.map((a) => [a.admittedMembershipId!, { studentOn: dayOf(a.antiRaggingStudentAt), parentOn: dayOf(a.antiRaggingParentAt) }]));
  const boarding = new Set(beds.map((b) => b.membershipId));
  return {
    stored,
    admitted,
    state: (id: string) => stateOf(year, stored.get(id), admitted.get(id), boarding.has(id), awaiting.has(id)),
  };
}

/** The year's rolls: whoever was here after its first term began. */
async function rolls(schoolId: string, zone: string, year: number, ids?: readonly string[]): Promise<RollStudent[]> {
  const [all, sessions] = await Promise.all([rollOf(schoolId, zone, ids), sessionsOf(schoolId, [year])]);
  return all.filter((s) => onRolls(s, sessions.get(year)!.session));
}
const hasLeft = (s: RollStudent, today: string) => s.left !== null && s.left <= today;

/* -------------------------------------------------------------------------- */
/* The office                                                                   */
/* -------------------------------------------------------------------------- */

/** The students of a year with what is recorded of each, in the list's full order. */
async function everybody(schoolId: string, zone: string, year: number, today: string): Promise<UndertakingRow[]> {
  const on = await rolls(schoolId, zone, year);
  const [records, people, programmes] = await Promise.all([
    recordsOf(schoolId, zone, year, today, null),
    db.membership.findMany({ where: { schoolId, role: "STUDENT" }, select: { id: true, studentCode: true, user: { select: { name: true, preferredName: true } } } }),
    db.programme.findMany({ where: { schoolId }, select: { id: true, code: true, name: true } }),
  ]);
  const person = new Map(people.map((p) => [p.id, p]));
  const course = new Map(programmes.map((p) => [p.id, p]));
  return on
    .map((s) => ({
      ...records.state(s.id),
      studentMembershipId: s.id,
      name: nameOf(person.get(s.id)!.user),
      studentCode: person.get(s.id)!.studentCode,
      course: (s.seat && course.get(s.seat.programmeId)) ?? null,
      yearOfStudy: s.seat ? yearOfStudyIn(s, year, today).year : null,
      left: hasLeft(s, today),
      seen: records.stored.get(s.id)?.updatedAt.toISOString() ?? NOT_YET,
    }))
    .sort((a, b) => (a.course?.name ?? "\uffff").localeCompare(b.course?.name ?? "\uffff") || (a.course?.id ?? "").localeCompare(b.course?.id ?? "") || (a.yearOfStudy ?? 0) - (b.yearOfStudy ?? 0) || a.name.localeCompare(b.name) || a.studentMembershipId.localeCompare(b.studentMembershipId));
}

const NO_COURSE = "NONE";
const courseKey = (r: Pick<UndertakingRow, "course">) => r.course?.id ?? NO_COURSE;
/** What is still to be asked for: of somebody who has left, nothing. */
const asked = (r: UndertakingRow) => !r.left && r.missing.length > 0;
const reminderKey = (year: number, course: string) => `${year}:${course}`;

/** The last reminder of each course for a year, from the college's own log. */
async function reminded(client: Tx, schoolId: string, keys: readonly string[]): Promise<Map<string, Date>> {
  const lines = await client.auditLog.findMany({ where: { schoolId, action: "undertaking.remind", targetId: { in: [...keys] } }, orderBy: { createdAt: "asc" }, select: { targetId: true, createdAt: true } });
  return new Map(lines.map((l) => [l.targetId!, l.createdAt]));
}
const mayRemindAgain = (last: string | null, today: string) => last === null || addDaysToKey(last, UNDERTAKING_REMIND_DAYS) <= today;

export async function undertakings(ctx: ActiveContext, asks: UndertakingsQuery = {}): Promise<Undertakings> {
  const desk = await collegeDesk(ctx, READERS);
  const zone = await collegeZone(desk.schoolId);
  const today = todayKey(zone);
  const thisYear = academicYear(today);
  const year = Math.min(asks.year ?? thisYear, thisYear);
  const all = await everybody(desk.schoolId, zone, year, today);
  const byCourse = new Map<string, UndertakingRow[]>();
  for (const r of all) byCourse.set(courseKey(r), [...(byCourse.get(courseKey(r)) ?? []), r]);
  const last = year === thisYear ? await reminded(db, desk.schoolId, [...byCourse.keys()].map((k) => reminderKey(year, k))) : new Map<string, Date>();
  const courses = [...byCourse].map(([key, rows]) => {
    const at = last.get(reminderKey(year, key));
    const remindedOn = at ? dateKeyInZone(at, zone) : null;
    const missing = rows.filter(asked).length;
    return { course: rows[0]!.course, students: rows.filter((r) => !r.left && !r.awaitsResults).length, missing, remindedOn, canRemind: desk.role === "ADMIN" && year === thisYear && missing > 0 && mayRemindAgain(remindedOn, today) };
  });
  const q = asks.q?.toLowerCase();
  const found = all.filter((r) => (!asks.course || courseKey(r) === asks.course) && (asks.show === "ALL" || asked(r)) && (!q || r.name.toLowerCase().includes(q) || r.studentCode?.toLowerCase().includes(q)));
  const pages = Math.max(1, Math.ceil(found.length / UNDERTAKINGS_A_PAGE));
  const page = Math.min(asks.page ?? 1, pages);
  return {
    year,
    years: Array.from({ length: Math.min(6, thisYear - UNDERTAKING_FIRST_YEAR + 1) }, (_, i) => thisYear - i),
    thisYear,
    courses,
    items: found.slice((page - 1) * UNDERTAKINGS_A_PAGE, page * UNDERTAKINGS_A_PAGE),
    total: found.length,
    page,
    pages,
    canWrite: desk.role === "ADMIN",
  };
}

/**
 * How many had given a year's undertaking by a day, for the committee's report on ragging (committee-reports.ts): of the
 * students here on that day who are asked, those whose own and those whose parent's is recorded as given by then. The year is the one the
 * day falls in; null for a year before the regulations.
 */
export async function undertakingsBy(schoolId: string, zone: string, day: string): Promise<{ asked: number; students: number; parents: number } | null> {
  const year = academicYear(day);
  if (year < UNDERTAKING_FIRST_YEAR) return null;
  const [on, records] = await Promise.all([rolls(schoolId, zone, year), recordsOf(schoolId, zone, year, day, null)]);
  const here = on.filter((s) => s.joined <= day && !hasLeft(s, day)).map((s) => records.state(s.id)).filter((s) => !s.awaitsResults);
  const by = (given: string | null) => given !== null && given <= day;
  return { asked: here.length, students: here.filter((s) => by(s.studentOn)).length, parents: here.filter((s) => by(s.parentOn)).length };
}

/** One change of a college's undertakings at a time, so that what a refusal rests on is read under the lock. */
const lock = (tx: Tx, schoolId: string) => tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`ragging-undertakings:${schoolId}`}))`;

/** An undertaking of a year is given from January before it, when admission may begin, to its last day, and never tomorrow. */
function checkDay(day: string | null, year: number, today: string, field: string): void {
  if (day === null) return;
  if (day > today) throw new RuleRefusal("undertakings.refuseAhead", 422, undefined, field);
  if (day < `${year}-01-01` || day > yearSpan(year).to) throw new RuleRefusal("undertakings.refuseOtherYear", 422, undefined, field);
}

export async function saveUndertaking(ctx: ActiveContext, studentMembershipId: string, input: UndertakingSave): Promise<void> {
  const desk = await collegeDesk(ctx, WRITERS);
  const zone = await collegeZone(desk.schoolId);
  const today = todayKey(zone);
  const { year } = input;
  if (year > academicYear(today)) throw new RuleRefusal("undertakings.refuseYear", 422, undefined, "year");
  const [student] = await rolls(desk.schoolId, zone, year, [studentMembershipId]);
  if (!student) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lock(tx, desk.schoolId);
    const records = await recordsOf(desk.schoolId, zone, year, today, [studentMembershipId], tx);
    const was = records.stored.get(studentMembershipId);
    // What stands under somebody who has left may be put right; nothing new is asked of them.
    if (hasLeft(student, today) && !was) throw new RuleRefusal("undertakings.refuseLeft", 409);
    const admission = records.admitted.get(studentMembershipId);
    // The admission's own day is not copied: put right there, it is right here.
    const own = (day: string | null, from: string | null | undefined, field: string) => {
      if (day !== null && day === from) return null;
      if (day === null && from) throw new RuleRefusal("undertakings.refuseAdmissionDay", 422, undefined, field);
      checkDay(day, year, today, field);
      return day;
    };
    const bed = records.state(studentMembershipId).fromHostel;
    // Not sent: the form had no box for it, as the student had a bed when it was drawn. What is stored then stays.
    const typed = input.livesWhere === undefined ? (was?.livesWhere ?? null) : input.livesWhere;
    const lives = bed ? "HOSTEL" : typed;
    checkDay(input.lodgingOn, year, today, "lodgingOn");
    const said = input.livesWhere !== undefined || input.lodgingOn !== (was?.lodgingOn ?? null);
    if (said && input.lodgingOn && lives !== "HOSTEL" && lives !== "LODGING") throw input.livesWhere === undefined ? new RuleRefusal("undertakings.refuseBedEnded", 422, undefined, "lodgingOn") : new RuleRefusal("undertakings.refuseLodgingDay", 422, undefined, "livesWhere");
    const portalRef = input.portalRef || null;
    const to = { studentOn: own(input.studentOn, admission?.studentOn, "studentOn"), parentOn: own(input.parentOn, admission?.parentOn, "parentOn"), how: input.how, portalRef, livesWhere: bed ? (was?.livesWhere ?? null) : typed, lodgingOn: input.lodgingOn };
    if (!to.how && (to.studentOn || to.parentOn || to.lodgingOn)) throw new RuleRefusal("undertakings.refuseHow", 422, undefined, "how");
    if (to.how === "PORTAL" && !portalRef) throw new RuleRefusal("undertakings.refuseNoRef", 422, undefined, "portalRef");
    if (to.how !== "PORTAL" && portalRef) throw new RuleRefusal("undertakings.refuseRefOnPaper", 422, undefined, "how");
    const before: Omit<Stored, "updatedAt"> = was ?? { studentOn: null, parentOn: null, how: null, portalRef: null, livesWhere: null, lodgingOn: null };
    if ((Object.keys(to) as (keyof typeof to)[]).every((k) => to[k] === before[k])) return;
    if (input.seen !== (was?.updatedAt.toISOString() ?? NOT_YET)) throw new RuleRefusal("undertakings.refuseChanged", 409);
    const row = await tx.raggingUndertaking.upsert({ where: { studentMembershipId_year: { studentMembershipId, year } }, create: { ...to, schoolId: desk.schoolId, studentMembershipId, year, byUserId: desk.userId }, update: { ...to, byUserId: desk.userId }, select: { id: true } });
    // The year alone: neither the days nor where the student lives.
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "undertaking.record", targetType: "RaggingUndertaking", targetId: row.id, meta: { year } }, tx);
  });
}

/** Papers collected together: fills in only what is missing of the student's and the parent's, and leaves every other word. If one of them cannot be marked, nobody is. */
export async function markPapers(ctx: ActiveContext, input: UndertakingsPaper): Promise<{ marked: number }> {
  const desk = await collegeDesk(ctx, WRITERS);
  const zone = await collegeZone(desk.schoolId);
  const today = todayKey(zone);
  const { year, on } = input;
  if (year > academicYear(today)) throw new RuleRefusal("undertakings.refuseYear", 422, undefined, "year");
  checkDay(on, year, today, "on");
  const ids = [...new Set(input.studentMembershipIds)];
  const here = (await rolls(desk.schoolId, zone, year, ids)).filter((s) => !hasLeft(s, today));
  if (here.length !== ids.length) throw new RuleRefusal("undertakings.refuseStudents", 409);
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lock(tx, desk.schoolId);
    const records = await recordsOf(desk.schoolId, zone, year, today, ids, tx);
    let marked = 0;
    for (const id of ids) {
      const state = records.state(id);
      const fill = { ...(state.studentOn ? {} : { studentOn: on }), ...(state.parentOn ? {} : { parentOn: on }) };
      if (Object.keys(fill).length === 0) continue;
      const how = state.how ?? "PAPER";
      await tx.raggingUndertaking.upsert({ where: { studentMembershipId_year: { studentMembershipId: id, year } }, create: { ...fill, how, schoolId: desk.schoolId, studentMembershipId: id, year, byUserId: desk.userId }, update: { ...fill, how, byUserId: desk.userId } });
      marked++;
    }
    if (marked > 0) await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "undertaking.papers", targetType: "School", targetId: desk.schoolId, meta: { year, count: marked } }, tx);
    return { marked };
  });
}

const AT_ONCE = 20;

/**
 * Tells the students of one course whose undertaking of this year is missing, and a guardian where the parent's is, if that
 * guardian may see it. A course once in seven days: the log's line is written first, under the lock, so that two presses
 * send one round.
 */
export async function remindMissing(ctx: ActiveContext, course: string): Promise<UndertakingsReminded> {
  const desk = await collegeDesk(ctx, WRITERS);
  const zone = await collegeZone(desk.schoolId);
  const today = todayKey(zone);
  const year = academicYear(today);
  const all = (await everybody(desk.schoolId, zone, year, today)).filter((r) => courseKey(r) === course);
  if (all.length === 0) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const missing = all.filter(asked);
  if (missing.length === 0) return { students: 0, guardians: 0, alreadyOn: null };
  const key = reminderKey(year, course);
  const alreadyOn = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lock(tx, desk.schoolId);
    const at = (await reminded(tx, desk.schoolId, [key])).get(key);
    const last = at ? dateKeyInZone(at, zone) : null;
    if (!mayRemindAgain(last, today)) return last;
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "undertaking.remind", targetType: "RaggingUndertaking", targetId: key, meta: { year, students: missing.length } }, tx);
    return null;
  });
  if (alreadyOn) return { students: 0, guardians: 0, alreadyOn };
  const [users, guardians] = await Promise.all([
    db.membership.findMany({ where: { schoolId: desk.schoolId, id: { in: missing.map((r) => r.studentMembershipId) } }, select: { id: true, userId: true } }),
    guardiansToTell(missing.filter((r) => r.missing.includes("PARENT")).map((r) => r.studentMembershipId), "ATTENDANCE"),
  ]);
  const label = `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
  const nameFor = new Map(missing.map((r) => [r.studentMembershipId, r.name]));
  const notices = [
    ...users.map((u) => ({ userId: u.userId, bodyKey: "undertakings.noticeStudent" as const, bodyVars: { year: label }, url: "/student/academics" })),
    ...[...guardians].flatMap(([id, to]) => to.map((userId) => ({ userId, bodyKey: "undertakings.noticeParent" as const, bodyVars: { year: label, name: nameFor.get(id) ?? "" }, url: `/parent/academics?child=${id}` }))),
  ];
  for (let i = 0; i < notices.length; i += AT_ONCE)
    await Promise.all(notices.slice(i, i + AT_ONCE).map((n) => notify({ ...n, schoolId: desk.schoolId, kind: "SYSTEM", titleKey: "undertakings.noticeTitle", meta: { event: "undertaking.remind" } }).catch((error) => console.error("[undertakings] notify", error instanceof Error ? error.name : "error"))));
  return { students: users.length, guardians: notices.length - users.length, alreadyOn: null };
}

/* -------------------------------------------------------------------------- */
/* The student, and a guardian the student lets see                             */
/* -------------------------------------------------------------------------- */

async function yearsOf(schoolId: string, id: string, nowAlone: boolean): Promise<Omit<MyUndertakings, "allowed">> {
  const zone = await collegeZone(schoolId);
  const today = todayKey(zone);
  const thisYear = academicYear(today);
  const [rows, application, now] = await Promise.all([
    db.raggingUndertaking.findMany({ where: { schoolId, studentMembershipId: id }, select: { year: true } }),
    db.collegeApplication.findFirst({ where: { schoolId, admittedMembershipId: id }, select: { round: { select: { intakeYear: true } } } }),
    rolls(schoolId, zone, thisYear, [id]),
  ]);
  const here = now.some((s) => !hasLeft(s, today));
  const years = nowAlone ? new Set(here ? [thisYear] : []) : new Set([...rows.map((r) => r.year), ...(application ? [application.round.intakeYear] : []), ...(here ? [thisYear] : [])]);
  return { thisYear, years: await Promise.all([...years].sort((a, b) => b - a).map(async (y) => (await recordsOf(schoolId, zone, y, today, [id])).state(id))) };
}

/**
 * A student's undertakings, year by year: their own, or a child's for a guardian, whom an adult student must let see their
 * attendance, as for the page they stand on. Where the student lives is another permission, the hostel's: without it that
 * part is left out for a guardian, and not only its answer. `nowAlone`: this year's, and no earlier one.
 */
export async function myUndertakings(ctx: ActiveContext, studentMembershipId?: string, nowAlone = false): Promise<MyUndertakings> {
  if (ctx.role === "STUDENT" && ctx.schoolId && ctx.membershipId) {
    if (studentMembershipId && studentMembershipId !== ctx.membershipId) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    const { schoolId } = await collegeDesk(ctx, ["STUDENT"]);
    return { allowed: true, ...(await yearsOf(schoolId, ctx.membershipId, nowAlone)) };
  }
  const link = await db.guardianship.findFirst({ where: { parentUserId: ctx.user.id, status: "ACTIVE", ...(studentMembershipId ? { studentMembershipId } : {}), student: { status: "ACTIVE", leftAt: null, school: { kind: { in: [...COLLEGE_KINDS] } } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { studentMembershipId: true, student: { select: { schoolId: true } } } });
  if (!link && studentMembershipId) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (!link) return { allowed: false, thisYear: academicYear(todayKey("UTC")), years: [] };
  const id = link.studentMembershipId;
  const { schoolId } = link.student;
  const [allowed, lives] = await Promise.all([parentMaySee(id, "ATTENDANCE", ctx.user.id), parentMaySee(id, "HOSTEL_TRANSPORT", ctx.user.id)]);
  // A guardian's session has no college of its own; the id is the guardianship's.
  const found = await forSchool(schoolId, () => yearsOf(schoolId, id, nowAlone));
  if (!allowed) return { allowed, thisYear: found.thisYear, years: [] };
  return { allowed, thisYear: found.thisYear, years: lives ? found.years : found.years.map((y) => ({ ...y, livesWhere: null, lodgingOn: null, fromHostel: false, missing: y.missing.filter((m) => m !== "LODGING") })) };
}

/**
 * What the first page of whoever gives this year's undertakings asks for: a student at a college whatever is missing of
 * theirs; a guardian, for each child at one, while a parent's is missing and the child lets them see it (myUndertakings).
 */
export async function undertakingsToGive(ctx: ActiveContext): Promise<UndertakingAsk[]> {
  const student = ctx.role === "STUDENT";
  const who = student
    ? [{ id: ctx.membershipId!, name: nameOf(ctx.user) }]
    : (await db.guardianship.findMany({ where: { parentUserId: ctx.user.id, status: "ACTIVE", student: { status: "ACTIVE", leftAt: null, school: { kind: { in: [...COLLEGE_KINDS] } } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { studentMembershipId: true, student: { select: { user: { select: { name: true, preferredName: true } } } } } })).map((g) => ({ id: g.studentMembershipId, name: nameOf(g.student.user) }));
  const asks = await Promise.all(who.map(async ({ id, name }) => {
    const mine = await myUndertakings(ctx, id, true);
    const missing = mine.years.find((y) => y.year === mine.thisYear)?.missing ?? [];
    return (student ? missing.length > 0 : missing.includes("PARENT")) ? [{ studentMembershipId: id, name, year: mine.thisYear, missing }] : [];
  }));
  return asks.flat();
}
