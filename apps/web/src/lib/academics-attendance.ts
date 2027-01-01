import "server-only";
import type { z } from "zod";
import type { attendanceReportSchema, AttendancePart, Condonation, CourseAttendance, eligibilitySchema, LectureRow, LectureSheet, lecturesSchema, LectureTaught, singleClassSaveSchema } from "@edulink/contracts";
import { attendanceByKind, condoneRule, FIRST_DEGREE_LEVELS, LECTURE_KINDS, SINGLE_CLASS_KINDS, TAUGHT_AS_KINDS } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { absenceNotesOn } from "./absence-notes";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { notify, notifyGuardians } from "./notify";
import { dateKeyInZone, dateKeyRange, isDateKey, parseTeachingDays, todayKey, weekdayOfKey } from "./dates";
import { academicsCaller, currentTerm, divisionNames, ensureLecturesForDay, headsDepartment, hodDepartments, nameOf, registeredStudying, studyingOn, type Caller } from "./academics";
import { canMissMore, isEligible, percentOf } from "./academics-rules";
import { earlierTeacherOn, hourTeacherOn, taughtBy, taughtEver, teacherOfLecture } from "./lecture-teacher";
import { lockClassDay, refuseClassClash, refuseSingleOverlap, roomOfClass, unmarkedHoursStand } from "./lecture-clash";
import { tellClass } from "./lecture-notices";
import { batchMemberIds, holdsOn, memberOn } from "./stream-records";
import { NOT_SENT } from "./exam-cell-rules";
import type { ActiveContext } from "./session";

/**
 * LECTURE ATTENDANCE (the college's academics, 4 October 2026).
 *
 * A faculty member marks each lecture — from the phone, through the offline
 * outbox, or on the web. A batch carries a clientId the device minted; the
 * same batch a second time writes nothing, so a replay after a dropped
 * signal is harmless. Late counts as attended.
 *
 * THE RULE. A student's percentage on an offering is the lectures they
 * attended over the lectures marked for them, computed on read and never
 * stored, against their programme's threshold (75; pharmacy, nursing and teacher education 80; law 70 —
 * Programme.attendanceThreshold). Below it they are a defaulter unless a
 * condonation was approved. The projection is how many of the lectures
 * still on the timetable before the term ends may be missed. Where the
 * council judges theory and practical apart (attendanceByKind), each is held
 * to its own figure and a shortage in either is a shortage.
 *
 * A STUDENT WHO CHANGED DIVISION (the owner, 22 December 2026: "Yes, count
 * it") has one figure for the course: the lectures marked for them in the
 * class they left count with those of the class they are in, theory and
 * practical each with its own. It is read from the registration they left
 * behind (DROPPED), so one who changed before that day is counted too.
 *
 * NOTICES, AND NO JOB. A defaulter is told (and their guardians, where
 * the consent record lets them see attendance) at most once a week per
 * offering: when a mark first takes them under the line, or when their
 * HOD opens the defaulter list. DefaulterNotice is the once-a-week record.
 *
 * CONDONATION. The student asks with a ground and a document; the HOD of
 * their programme's department approves when the shortfall is above the
 * department's floor (Department.condoneFloorPercent), forwards otherwise or
 * refuses; the principal decides what was forwarded. A law student's shortage is
 * excused by nobody, the principal included, below 65 in the subject or 70 over
 * all subjects (condoneRule; the owner, 22 December 2026: "No, stop it"). Moot
 * courts and practical training count first: their teacher adds each as a single
 * class to the register (addSingleClass). An excuse given earlier stops counting
 * for a form not yet sent; a form that is in keeps the decision it was sent on.
 *
 * FOR THE EXAMS MODULE: `eligibilityForTerm(termId)` — every registered
 * student on every offering of the term, with the percentage, the
 * threshold, whether condoned and whether eligible to sit.
 */

const ATTENDED = ["PRESENT", "LATE"];
const NOTICE_EVERY_MS = 7 * 24 * 60 * 60 * 1000;

/* -------------------------------------------------------- the arithmetic */

type Programme = { regulator: string; level: string };
type RegRow = { studentMembershipId: string; offeringId: string; courseId: string; name: string; courseCode: string; courseName: string; departmentId: string; threshold: number };

/** Theory or practical: a tutorial counts with the lectures, and so does every other class that is not a practical (a seminar, a test, a field visit, a moot court, a training day). */
type ClassKind = AttendancePart["kind"];
const KINDS: readonly ClassKind[] = ["THEORY", "PRACTICAL"];
const classKind = (lectureKind: string): ClassKind => (lectureKind === "LAB" ? "PRACTICAL" : "THEORY");
type Tally = Record<ClassKind, { held: number; attended: number; today: number }>;
const noTally = (): Tally => ({ THEORY: { held: 0, attended: 0, today: 0 }, PRACTICAL: { held: 0, attended: 0, today: 0 } });

/**
 * Lectures each offering still has on the timetable from today to the term's end, on teaching days the
 * college is open (TA-493): never a day before the term starts, and today's lectures counted (a lecture of
 * today already marked for a student is in their `held`, and attendanceRows takes it off their remaining).
 * Answered per student: an hour of one batch is that batch's students' alone, so another batch's hours are
 * never theirs to miss. An hour recorded as not held is not to come, and an extra class added for a coming day is.
 */
async function remainingBy(schoolId: string, offeringIds: string[], today: string, term: { startsOn: string; endsOn: string }, studentIds?: string[]): Promise<(offeringId: string, studentId: string) => Record<ClassKind, number>> {
  const from = today > term.startsOn ? today : term.startsOn;
  const to = term.endsOn;
  if (!offeringIds.length || from > to) return () => ({ THEORY: 0, PRACTICAL: 0 });
  const [slots, school, holidays] = await Promise.all([
    db.offeringSlot.findMany({ where: { offeringId: { in: offeringIds } }, select: { id: true, offeringId: true, weekday: true, kind: true, labBatchId: true } }),
    // With the college's days, its coming classes that the timetable does not say: read together, so that marking one absentee costs no read more.
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { teachingDays: true, lectures: { where: { offeringId: { in: offeringIds }, dateKey: { gte: from, lte: to }, OR: [{ slotId: null, cancelledAt: null }, { slotId: { not: null }, cancelledAt: { not: null } }] }, select: { offeringId: true, slotId: true, dateKey: true, kind: true, labBatchId: true } } } }),
    db.holiday.findMany({ where: { schoolId, startDateKey: { lte: to }, endDateKey: { gte: from } }, select: { startDateKey: true, endDateKey: true } }),
  ]);
  const changed = school.lectures;
  const teaching = new Set(parseTeachingDays(school.teachingDays));
  const days = dateKeyRange(from, to, 400).filter((d) => teaching.has(weekdayOfKey(d)) && !holidays.some((h) => h.startDateKey <= d && h.endDateKey >= d));
  const batchIds = [...new Set([...slots, ...changed].map((s) => s.labBatchId).filter((x): x is string => Boolean(x)))];
  const members = batchIds.length ? await db.labBatchMember.findMany({ where: { batchId: { in: batchIds }, ...(studentIds ? { studentMembershipId: { in: studentIds } } : {}) }, select: { batchId: true, studentMembershipId: true, fromKey: true, untilKey: true } }) : [];
  const spansBy = new Map<string, { batchId: string; fromKey: string; untilKey: string | null }[]>();
  for (const x of members) spansBy.set(x.studentMembershipId, [...(spansBy.get(x.studentMembershipId) ?? []), x]);
  const slotsBy = new Map<string, typeof slots>();
  for (const s of slots) slotsBy.set(s.offeringId, [...(slotsBy.get(s.offeringId) ?? []), s]);
  const extrasBy = new Map<string, typeof changed>();
  for (const l of changed) if (!l.slotId) extrasBy.set(l.offeringId, [...(extrasBy.get(l.offeringId) ?? []), l]);
  const notHeld = new Map<string, string[]>();
  for (const l of changed) if (l.slotId && days.includes(l.dateKey)) notHeld.set(l.slotId, [...(notHeld.get(l.slotId) ?? []), l.dateKey]);
  // The days of a weekday while a membership holds, counted once for each span of days.
  const counted = new Map<string, number>();
  const daysOf = (weekday: number, span: { fromKey: string; untilKey: string | null }): number => {
    const k = `${weekday}|${span.fromKey}|${span.untilKey ?? ""}`;
    const known = counted.get(k);
    if (known !== undefined) return known;
    const n = days.filter((d) => weekdayOfKey(d) === weekday && holdsOn(span, d)).length;
    counted.set(k, n);
    return n;
  };
  return (offeringId, studentId) => {
    const left: Record<ClassKind, number> = { THEORY: 0, PRACTICAL: 0 };
    for (const s of slotsBy.get(offeringId) ?? []) {
      const spans = s.labBatchId ? (spansBy.get(studentId) ?? []).filter((x) => x.batchId === s.labBatchId) : [{ fromKey: "", untilKey: null }];
      for (const span of spans) left[classKind(s.kind)] += daysOf(s.weekday, span) - (notHeld.get(s.id) ?? []).filter((d) => weekdayOfKey(d) === s.weekday && holdsOn(span, d)).length;
    }
    for (const l of extrasBy.get(offeringId) ?? []) if (!l.labBatchId || (spansBy.get(studentId) ?? []).some((x) => x.batchId === l.labBatchId && holdsOn(x, l.dateKey))) left[classKind(l.kind)] += 1;
    return left;
  };
}

/** Held and attended per offering and student, theory and practical apart; `today`, how many of the held are lectures of `today` (TA-493). */
async function countsBy(offeringIds: string[], studentIds: string[] | undefined, today: string): Promise<Map<string, Tally>> {
  const out = new Map<string, Tally>();
  if (!offeringIds.length) return out;
  const rows = await db.lectureAttendance.findMany({
    where: { lecture: { offeringId: { in: offeringIds }, cancelledAt: null }, ...(studentIds ? { studentMembershipId: { in: studentIds } } : {}) },
    select: { studentMembershipId: true, status: true, lecture: { select: { offeringId: true, dateKey: true, kind: true } } },
  });
  for (const r of rows) {
    const k = `${r.lecture.offeringId}|${r.studentMembershipId}`;
    const tally = out.get(k) ?? noTally();
    const v = tally[classKind(r.lecture.kind)];
    v.held += 1;
    if (ATTENDED.includes(r.status)) v.attended += 1;
    if (r.lecture.dateKey === today) v.today += 1;
    out.set(k, tally);
  }
  return out;
}

/** What a student left behind in the term: the registrations a change of division, or the student, dropped. Read with a registration, in the same query. */
const leftBehind = (termId: string) => ({ where: { termId, status: "DROPPED" }, select: { offeringId: true, offering: { select: { courseId: true } } } }) as const;
type WithLeft = { studentMembershipId: string; offeringId: string; student: { courseRegistrations: { offeringId: string; offering: { courseId: string } }[] }; offering: { courseId: string } };

/** `countsBy` for each registration, with what was marked for the student in the classes of the same course they were in before. */
async function countsWithEarlier(regs: readonly WithLeft[], studentIds: string[] | undefined, today: string): Promise<Map<string, Tally>> {
  const counts = await countsBy([...new Set(regs.map((r) => r.offeringId))], studentIds, today);
  const moved = regs.flatMap((r) => r.student.courseRegistrations.filter((x) => x.offering.courseId === r.offering.courseId && x.offeringId !== r.offeringId).map((x) => ({ r, from: x.offeringId })));
  if (!moved.length) return counts;
  // Not `today`: a lecture the old class held today is not one of the hours this class has today.
  const before = await countsBy([...new Set(moved.map((x) => x.from))], [...new Set(moved.map((x) => x.r.studentMembershipId))], "");
  for (const { r, from } of moved) {
    const earlier = before.get(`${from}|${r.studentMembershipId}`);
    if (!earlier) continue;
    const key = `${r.offeringId}|${r.studentMembershipId}`;
    const tally = counts.get(key) ?? noTally();
    for (const k of KINDS) {
      tally[k].held += earlier[k].held;
      tally[k].attended += earlier[k].attended;
    }
    counts.set(key, tally);
  }
  return counts;
}

/** Each student's percentage over every course they are registered on in the term, taken together. */
async function overallPercents(schoolId: string, termId: string, termEndsOn: string, studentIds: string[]): Promise<Map<string, number | null>> {
  if (!studentIds.length) return new Map();
  const regs = await db.courseRegistration.findMany({ where: { schoolId, termId, ...registeredStudying(termEndsOn), studentMembershipId: { in: studentIds } }, select: { studentMembershipId: true, offeringId: true, offering: { select: { courseId: true } }, student: { select: { courseRegistrations: leftBehind(termId) } } } });
  const counts = await countsWithEarlier(regs, studentIds, "");
  const sums = new Map(studentIds.map((id) => [id, { held: 0, attended: 0 }]));
  for (const r of regs) {
    const tally = counts.get(`${r.offeringId}|${r.studentMembershipId}`);
    const sum = sums.get(r.studentMembershipId);
    if (!tally || !sum) continue;
    for (const k of KINDS) {
      sum.held += tally[k].held;
      sum.attended += tally[k].attended;
    }
  }
  return new Map([...sums].map(([id, v]) => [id, percentOf(v.attended, v.held)]));
}

/**
 * The term's approved condonations: by student, for one offering or (null) every course. Below the
 * department's floor the decision is the principal's alone (docs/guide/principal.md, hod.md), so an HOD's
 * approval covers a course only while its percentage stands at or above the floor (TA-058): a student who
 * falls under it after the approval is no longer condoned, and asks again for the principal to decide. The same
 * holds, for the principal's approval as well, of what the council asks in the subject and over all subjects
 * (`councilMet`). An approval is the course's, whichever division's class of it the student is in now.
 */
async function condonedBy(schoolId: string, termId: string): Promise<{ students: Set<string>; covers: (studentId: string, courseId: string, percent: number | null, floor: number, councilMet: boolean) => boolean }> {
  const rows = await db.attendanceCondonation.findMany({ where: { schoolId, termId, status: { in: ["HOD_APPROVED", "PRINCIPAL_APPROVED"] } }, select: { studentMembershipId: true, offeringId: true, status: true } });
  const courseOf = await coursesOfOfferings(rows.map((r) => r.offeringId));
  return {
    students: new Set(rows.map((r) => r.studentMembershipId)),
    covers: (s, course, percent, floor, councilMet) => councilMet && rows.some((r) => r.studentMembershipId === s && (r.offeringId === null || courseOf.get(r.offeringId) === course) && (r.status === "PRINCIPAL_APPROVED" || percent === null || percent >= floor)),
  };
}

/** The course each offering is a class of. */
async function coursesOfOfferings(offeringIds: readonly (string | null)[]): Promise<Map<string, string>> {
  const ids = [...new Set(offeringIds.filter((x): x is string => Boolean(x)))];
  return new Map((ids.length ? await db.courseOffering.findMany({ where: { id: { in: ids } }, select: { id: true, courseId: true } }) : []).map((o) => [o.id, o.courseId]));
}

/**
 * Every registered student's attendance on the term's offerings, narrowed
 * as asked. One function for the student's page, the family's, the
 * defaulter lists, the condonation desk and the exams module. `lowest` is the
 * figure a condonation is weighed on: the lowest of the kinds of class that fall short.
 */
export async function attendanceRows(schoolId: string, termId: string, filter: { studentMembershipId?: string; studentMembershipIds?: string[]; offeringIds?: string[]; departmentIds?: string[] } = {}): Promise<(CourseAttendance & { studentMembershipId: string; courseId: string; name: string; departmentId: string; lowest: number | null })[]> {
  const term = await db.academicTerm.findUniqueOrThrow({ where: { id: termId }, select: { startsOn: true, endsOn: true } });
  const regs = await db.courseRegistration.findMany({
    where: {
      schoolId,
      termId,
      // Not one who left before the term's last day (TA-003): a graduate stays on the term they finished.
      ...registeredStudying(term.endsOn),
      ...(filter.studentMembershipId ? { studentMembershipId: filter.studentMembershipId } : {}),
      ...(filter.studentMembershipIds ? { studentMembershipId: { in: filter.studentMembershipIds } } : {}),
      ...(filter.offeringIds ? { offeringId: { in: filter.offeringIds } } : {}),
      ...(filter.departmentIds ? { offering: { course: { scheme: { programme: { departmentId: { in: filter.departmentIds } } } } } } : {}),
    },
    select: {
      studentMembershipId: true,
      offeringId: true,
      student: { select: { user: { select: { name: true, preferredName: true } }, academicSeat: { select: { programme: { select: { regulator: true, level: true, attendanceThreshold: true, department: { select: { condoneFloorPercent: true } } } } } }, courseRegistrations: leftBehind(termId) } },
      offering: { select: { courseId: true, course: { select: { code: true, name: true, scheme: { select: { programme: { select: { departmentId: true, regulator: true, level: true, attendanceThreshold: true, department: { select: { condoneFloorPercent: true } } } } } } } } } },
    },
  });
  const rows: RegRow[] = regs.map((r) => ({
    studentMembershipId: r.studentMembershipId,
    offeringId: r.offeringId,
    courseId: r.offering.courseId,
    name: nameOf(r.student.user),
    courseCode: r.offering.course.code,
    courseName: r.offering.course.name,
    departmentId: r.offering.course.scheme.programme.departmentId,
    // The student's own programme's rule: a law student on another department's elective is still held to 70.
    threshold: r.student.academicSeat?.programme.attendanceThreshold ?? r.offering.course.scheme.programme.attendanceThreshold,
  }));
  // The floor of the department that decides each student's condonation: their own programme's, as decideCondonation reads it (TA-058).
  const floorOf = new Map(regs.map((r) => [`${r.offeringId}|${r.studentMembershipId}`, r.student.academicSeat?.programme.department.condoneFloorPercent ?? r.offering.course.scheme.programme.department.condoneFloorPercent]));
  // The council's rule is the student's own programme's too, as the threshold is.
  const programmeOf = new Map<string, Programme>(regs.map((r) => [`${r.offeringId}|${r.studentMembershipId}`, r.student.academicSeat?.programme ?? r.offering.course.scheme.programme]));
  const offeringIds = [...new Set(rows.map((r) => r.offeringId))];
  const tz = (await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;
  const today = todayKey(tz);
  const only = filter.studentMembershipId ? [filter.studentMembershipId] : filter.studentMembershipIds;
  const [counts, condoned, remaining] = await Promise.all([countsWithEarlier(regs, only, today), condonedBy(schoolId, termId), remainingBy(schoolId, offeringIds, today, term, only)]);
  const councilOf = (r: RegRow) => condoneRule(programmeOf.get(`${r.offeringId}|${r.studentMembershipId}`)!);
  // Read only for a student whose approval rests on it.
  const overall = await overallPercents(schoolId, termId, term.endsOn, [...new Set(rows.filter((r) => councilOf(r) && condoned.students.has(r.studentMembershipId)).map((r) => r.studentMembershipId))]);
  return rows
    .map((r) => {
      const key = `${r.offeringId}|${r.studentMembershipId}`;
      const tally = counts.get(key) ?? noTally();
      const ahead = remaining(r.offeringId, r.studentMembershipId);
      const figures = (kinds: readonly ClassKind[], threshold: number) => {
        const sum = (of: (k: ClassKind) => number) => kinds.reduce((n, k) => n + of(k), 0);
        const held = sum((k) => tally[k].held);
        const attended = sum((k) => tally[k].attended);
        // Today's lectures are in the timetable's count until marked; one marked for this student is in their held (TA-493).
        const left = Math.max(0, sum((k) => ahead[k]) - (today >= term.startsOn ? sum((k) => tally[k].today) : 0));
        return { held, attended, percent: percentOf(attended, held), threshold, remaining: left, canMiss: canMissMore({ attended, held, remaining: left, threshold }) };
      };
      const split = attendanceByKind(programmeOf.get(key)!, r.threshold);
      const parts: AttendancePart[] = split ? KINDS.map((kind) => ({ kind, ...figures([kind], kind === "PRACTICAL" ? split.practical : split.theory) })).filter((p) => p.held > 0 || p.remaining > 0) : [];
      const margin = (p: { percent: number | null; threshold: number }) => (p.percent === null ? Infinity : p.percent - p.threshold);
      // The kind furthest under its rule, or nearest to it, decides the course; with none apart, every class together.
      const { held, attended, percent, threshold, remaining: left, canMiss } = parts.length ? parts.reduce((a, b) => (margin(b) < margin(a) ? b : a)) : figures(KINDS, r.threshold);
      const shortOf = parts.filter((p) => margin(p) < 0).map((p) => p.percent!);
      const lowest = shortOf.length ? Math.min(...shortOf) : percent;
      const council = councilOf(r);
      const over = overall.get(r.studentMembershipId) ?? null;
      const isCondoned = condoned.covers(r.studentMembershipId, r.courseId, lowest, floorOf.get(key) ?? 0, !council || ((lowest === null || lowest >= council.subject) && (over === null || over >= council.overall)));
      return { ...r, held, attended, percent, threshold, remaining: left, canMiss, condoned: isCondoned, eligible: isEligible(percent, threshold, isCondoned), lowest, ...(parts.length ? { parts } : {}) };
    })
    .sort((a, b) => a.courseCode.localeCompare(b.courseCode) || a.name.localeCompare(b.name));
}

/**
 * THE ELIGIBILITY LIST, for the exams module's forms: every student
 * registered on every offering of the term, with the percentage (null when
 * nothing is marked yet), the threshold, whether a condonation covers it
 * and whether they may sit. Read through the caller's session (row-level
 * security keeps it to their college); the caller decides who may ask.
 */
export async function eligibilityForTerm(termId: string, opts: { studentMembershipId?: string } = {}): Promise<{ studentMembershipId: string; name: string; offeringId: string; courseCode: string; percent: number | null; threshold: number; condoned: boolean; eligible: boolean }[]> {
  const term = await db.academicTerm.findUnique({ where: { id: termId }, select: { schoolId: true } });
  if (!term) return [];
  const rows = await attendanceRows(term.schoolId, termId, opts);
  return rows.map((r) => ({ studentMembershipId: r.studentMembershipId, name: r.name, offeringId: r.offeringId, courseCode: r.courseCode, percent: r.percent, threshold: r.threshold, condoned: r.condoned, eligible: r.eligible }));
}

/** GET /academics/eligibility — the list as the office, the head, an HOD (their departments) or the exam controller reads it. */
export async function eligibilityList(ctx: ActiveContext, termId: string): Promise<z.infer<typeof eligibilitySchema>> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL", "HOD", "EXAM_CONTROLLER"]);
  const term = await db.academicTerm.findFirst({ where: { id: termId, schoolId: c.schoolId }, select: { id: true } });
  if (!term) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const rows = await attendanceRows(c.schoolId, term.id, c.role === "HOD" ? { departmentIds: (await hodDepartments(c)).map((d) => d.id) } : {});
  return { termId: term.id, rows: rows.map((r) => ({ studentMembershipId: r.studentMembershipId, name: r.name, offeringId: r.offeringId, courseCode: r.courseCode, percent: r.percent, threshold: r.threshold, condoned: r.condoned, eligible: r.eligible })) };
}

/* ---------------------------------------------------------------- notices */

/** The words of a shortage notice: a course whose theory and practicals are judged apart names the one the figure is of. */
const SHORT_WORDS = {
  ALL: { own: "academics.notifyDefaulterBody", guardian: "academics.notifyDefaulterGuardianBody" },
  THEORY: { own: "academics.notifyDefaulterTheoryBody", guardian: "academics.notifyDefaulterGuardianTheoryBody" },
  PRACTICAL: { own: "academics.notifyDefaulterPracticalBody", guardian: "academics.notifyDefaulterGuardianPracticalBody" },
} as const;

/** Tell each defaulter (and their guardians, where allowed) once a week per offering at most. Returns how many were told. */
async function sendDefaulterNotices(schoolId: string, rows: { studentMembershipId: string; offeringId: string; courseCode: string; courseName: string; percent: number | null; threshold: number; parts?: AttendancePart[] }[]): Promise<number> {
  let sent = 0;
  const since = new Date(Date.now() - NOTICE_EVERY_MS);
  for (const r of rows) {
    if (r.percent === null) continue;
    const recent = await db.defaulterNotice.findFirst({ where: { offeringId: r.offeringId, studentMembershipId: r.studentMembershipId, sentAt: { gte: since } }, select: { id: true } });
    if (recent) continue;
    const student = await db.membership.findUnique({ where: { id: r.studentMembershipId }, select: { userId: true } });
    if (!student) continue;
    await db.defaulterNotice.create({ data: { schoolId, studentMembershipId: r.studentMembershipId, offeringId: r.offeringId, percentTenths: Math.round(r.percent * 10) } });
    const vars = { course: `${r.courseCode} ${r.courseName}`, percent: String(r.percent), threshold: r.threshold };
    const words = SHORT_WORDS[r.parts?.find((p) => p.percent === r.percent && p.threshold === r.threshold)?.kind ?? "ALL"];
    await notify({ userId: student.userId, schoolId, kind: "ATTENDANCE", titleKey: "academics.notifyDefaulterTitle", titleVars: vars, bodyKey: words.own, bodyVars: vars, url: "/student/academics" });
    // Only the guardians the student has granted ATTENDANCE to (notifyGuardians asks per guardian, TA-555).
    await notifyGuardians(r.studentMembershipId, (child) => ({ schoolId, kind: "ATTENDANCE", titleKey: "academics.notifyDefaulterGuardianTitle", titleVars: { child }, bodyKey: words.guardian, bodyVars: { ...vars, child }, url: "/parent/academics" }), "ATTENDANCE");
    sent += 1;
  }
  return sent;
}

/**
 * The attendance report: an offering's, a department's or the term's, all
 * students or the defaulters. Faculty read their own offerings; the HOD
 * their department — and opening the defaulter list is when the defaulters
 * who have not heard this week are told.
 */
export async function attendanceReport(ctx: ActiveContext, query: { termId?: string; offeringId?: string; departmentId?: string; defaultersOnly?: "0" | "1" }): Promise<z.infer<typeof attendanceReportSchema>> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD", "ADMIN", "PRINCIPAL"]);
  const today = todayKey(c.timeZone);
  const term = query.termId ? await db.academicTerm.findFirst({ where: { id: query.termId, schoolId: c.schoolId } }) : await currentTerm(c.schoolId, today);
  if (!term) return { termId: null, rows: [], noticesSent: 0 };
  const filter: { offeringIds?: string[]; departmentIds?: string[] } = {};
  if (c.role === "FACULTY") {
    const mine = await db.courseOffering.findMany({ where: { schoolId: c.schoolId, termId: term.id, facultyMembershipId: c.membershipId, ...(query.offeringId ? { id: query.offeringId } : {}) }, select: { id: true } });
    filter.offeringIds = mine.map((m) => m.id);
  } else if (c.role === "HOD") {
    filter.departmentIds = (await hodDepartments(c)).map((d) => d.id).filter((id) => !query.departmentId || id === query.departmentId);
    if (query.offeringId) filter.offeringIds = [query.offeringId];
  } else {
    if (query.offeringId) filter.offeringIds = [query.offeringId];
    if (query.departmentId) filter.departmentIds = [query.departmentId];
  }
  let rows = await attendanceRows(c.schoolId, term.id, filter);
  if (query.defaultersOnly === "1") rows = rows.filter((r) => !r.eligible);
  let noticesSent = 0;
  if (c.role === "HOD" && query.defaultersOnly === "1") noticesSent = await sendDefaulterNotices(c.schoolId, rows.filter((r) => !r.eligible));
  const last = rows.length ? await db.defaulterNotice.groupBy({ by: ["offeringId", "studentMembershipId"], where: { schoolId: c.schoolId, offeringId: { in: [...new Set(rows.map((r) => r.offeringId))] } }, _max: { sentAt: true } }) : [];
  const lastBy = new Map(last.map((l) => [`${l.offeringId}|${l.studentMembershipId}`, l._max.sentAt]));
  return { termId: term.id, rows: rows.map((r) => ({ ...r, lastNoticeAt: lastBy.get(`${r.offeringId}|${r.studentMembershipId}`)?.toISOString() ?? null })), noticesSent };
}

/* --------------------------------------------------------------- lectures */

export const LECTURE_SELECT = {
  id: true,
  offeringId: true,
  slotId: true,
  topic: true,
  cancelReason: true,
  dateKey: true,
  startMinute: true,
  endMinute: true,
  kind: true,
  roomId: true,
  substituteMembershipId: true,
  facultyMembershipId: true,
  offering: { select: { divisionId: true, facultyMembershipId: true, roomId: true, course: { select: { code: true, name: true, scheme: { select: { programme: { select: { departmentId: true } } } } } }, _count: { select: { registrations: { where: { status: "REGISTERED" } } } } } },
  _count: { select: { attendance: true } },
  // A LAB lecture for one batch (stream records, 5 Oct 2026): its roster is the batch's.
  labBatchId: true,
  // Its members as dated rows: a lecture counts the batch of its own day (S4B-0).
  labBatch: { select: { name: true, members: { select: { fromKey: true, untilKey: true } } } },
} as const;
type LectureFull = { id: string; offeringId: string; slotId: string | null; topic: string | null; cancelReason: string | null; dateKey: string; startMinute: number; endMinute: number; kind: string; roomId: string | null; substituteMembershipId: string | null; offering: { divisionId: string | null; facultyMembershipId: string | null; roomId: string | null; course: { code: string; name: string; scheme: { programme: { departmentId: string } } }; _count: { registrations: number } }; _count: { attendance: number }; labBatchId?: string | null; labBatch?: { name: string; members: { fromKey: string; untilKey: string | null }[] } | null };

export const isSingle = (kind: string): kind is (typeof SINGLE_CLASS_KINDS)[number] => (SINGLE_CLASS_KINDS as readonly string[]).includes(kind);
/** A class's kind as every phone reads it, and its own name in the field from which that phone can read it (the contract's CLASS_KINDS). */
export const kindOf = (kind: string): { kind: "LECTURE" | "LAB" | "TUTORIAL"; classKind?: (typeof SINGLE_CLASS_KINDS)[number]; exactKind?: string } =>
  (LECTURE_KINDS as readonly string[]).includes(kind) ? { kind: kind as "LECTURE" } : isSingle(kind) ? { kind: "TUTORIAL", classKind: kind } : { kind: "TUTORIAL", exactKind: kind };

export async function lectureRows(lectures: LectureFull[], me: string): Promise<LectureRow[]> {
  const divisions = await divisionNames(lectures.map((l) => l.offering.divisionId));
  const roomIds = [...new Set(lectures.map(roomOfClass).filter((x): x is string => Boolean(x)))];
  const rooms = new Map((roomIds.length ? await db.room.findMany({ where: { id: { in: roomIds } }, select: { id: true, name: true } }) : []).map((r) => [r.id, r.name]));
  return lectures.map((l) => {
    const room = roomOfClass(l);
    return { lectureId: l.id, offeringId: l.offeringId, dateKey: l.dateKey, startMinute: l.startMinute, endMinute: l.endMinute, ...kindOf(l.kind), courseCode: l.offering.course.code, courseName: l.offering.course.name, divisionName: l.offering.divisionId ? (divisions.get(l.offering.divisionId) ?? null) : null, roomName: room ? (rooms.get(room) ?? null) : null, registered: l.labBatch ? l.labBatch.members.filter((m) => holdsOn(m, l.dateKey)).length : l.offering._count.registrations, marked: l._count.attendance, substitute: l.substituteMembershipId === me, labBatchName: l.labBatch?.name ?? null, topic: l.topic, added: l.slotId === null, ...(l.cancelReason !== null ? { cancelReason: l.cancelReason } : {}) };
  });
}

/** A teaching member's lectures on a day — their own offerings' and any they stand in for — made from the timetable on first read. */
export async function lecturesFor(c: Caller, date?: string): Promise<z.infer<typeof lecturesSchema>> {
  const dateKey = date && isDateKey(date) ? date : todayKey(c.timeZone);
  const mine = await db.courseOffering.findMany({ where: { schoolId: c.schoolId, ...taughtEver(c.membershipId) }, select: { id: true } });
  const { closed } = await ensureLecturesForDay(c.schoolId, dateKey, mine.map((m) => m.id));
  // Those not held are read too, each with its reason; one taken off as a mistake has none and is not shown.
  const all = await db.lecture.findMany({ where: { schoolId: c.schoolId, dateKey, AND: [{ OR: [{ cancelledAt: null }, { cancelReason: { not: null } }] }], OR: [{ AND: [taughtBy(c.membershipId)], substituteMembershipId: null }, { substituteMembershipId: c.membershipId }] }, select: { ...LECTURE_SELECT, cancelledAt: true }, orderBy: [{ startMinute: "asc" }, { id: "asc" }] });
  const notHeld = all.filter((l) => l.cancelledAt);
  return { dateKey, closed, lectures: await lectureRows(all.filter((l) => !l.cancelledAt), c.membershipId), ...(notHeld.length ? { notHeld: await lectureRows(notHeld, c.membershipId) } : {}) };
}

export async function myLectures(ctx: ActiveContext, date?: string): Promise<z.infer<typeof lecturesSchema>> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  return lecturesFor(c, date);
}

/**
 * The students of this batch whose marks of a lecture on `dateKey` are closed, each with the day their exam form was
 * sent (null when the form keeps no time: closed whatever the day). Eligibility is a snapshot taken when a form is
 * submitted (exam-cell.ts, the form's eligibilityJson; campaign S-22), and nothing re-reads the register for a form
 * that is in: a mark on or before that day would leave the decision and the register disagreeing, and a correction
 * is the condonation's. A lecture dated after it cannot disturb the decision and is recorded (A3-journeys-7). A form
 * counts while it is sent or approved. A refused one is its student's to put right and send again, and the attendance
 * is then read afresh (submitForm), so it closes nothing until it is sent again (23 December 2026).
 * AMENDED BY THE OWNER, 22 December 2026 ("Only that student"; R-58 of 5 October 2026 closed the lecture for the
 * whole class): the closing is the form's own student's alone, whatever stage the session is at. Everybody else in
 * the lecture is marked and corrected as if no form had been sent, a lecture nobody had marked included.
 */
export async function closedStudents(tx: typeof db, c: Pick<Caller, "schoolId" | "timeZone">, termId: string, dateKey: string, students: readonly string[]): Promise<Map<string, string | null>> {
  const forms = await tx.examForm.findMany({ where: { schoolId: c.schoolId, status: { notIn: [...NOT_SENT] }, session: { termId, kind: "REGULAR" }, studentMembershipId: { in: [...students] } }, select: { studentMembershipId: true, submittedAt: true } });
  const out = new Map<string, string | null>();
  for (const f of forms) {
    const sentOn = f.submittedAt ? dateKeyInZone(f.submittedAt, c.timeZone) : null;
    if (sentOn !== null && dateKey > sentOn) continue;
    const known = out.get(f.studentMembershipId);
    // Two forms of one term: the later day is the one that holds.
    if (known === undefined || (known !== null && (sentOn === null || sentOn > known))) out.set(f.studentMembershipId, sentOn);
  }
  return out;
}

/**
 * One student's marks over the term as one string: submitForm (exam-cell.ts) takes it before it reads the
 * eligibility and again once its form is sent, and reads the eligibility anew when a save landed in between.
 */
export async function marksRead(tx: Pick<typeof db, "lectureAttendance">, studentMembershipId: string, termId: string): Promise<string> {
  const rows = await tx.lectureAttendance.findMany({ where: { studentMembershipId, lecture: { cancelledAt: null, offering: { termId } } }, select: { lectureId: true, status: true }, orderBy: { lectureId: "asc" } });
  return rows.map((r) => `${r.lectureId}:${r.status}`).join("|");
}

/** The student's registrations on the lecture's course in its term, beside the one on the lecture's own class. */
const onCourse = (lecture: { offeringId: string; offering: { termId: string; courseId: string } }) => ({ where: { termId: lecture.offering.termId, offering: { courseId: lecture.offering.courseId }, NOT: { offeringId: lecture.offeringId } }, select: { offeringId: true, status: true, registeredAt: true } }) as const;
type ClassReg = { status: string; registeredAt: Date; student: { courseRegistrations: { offeringId: string; status: string; registeredAt: Date }[] } };

/**
 * Whether a student is of a class on a lecture's day (22 December 2026). One who changed division is of the class they
 * left until the day they moved and of the new one from that day, so each class's older registers can still be marked
 * and corrected and no lecture is counted for a class they were not in. `listed`: on the register, as is anybody with
 * a mark standing; `may`: a mark for them is taken, on the day of the move by either class. `nowOn`: the class they
 * are registered on now, null on this one.
 */
function placeOf(r: ClassReg, dateKey: string, timeZone: string): { listed: boolean; may: boolean; nowOn: string | null } | null {
  if (r.status === "REGISTERED") return { listed: !r.student.courseRegistrations.some((x) => x.status === "DROPPED") || dateKey >= dateKeyInZone(r.registeredAt, timeZone), may: true, nowOn: null };
  const now = r.student.courseRegistrations.find((x) => x.status === "REGISTERED");
  if (!now) return null;
  const moved = dateKeyInZone(now.registeredAt, timeZone);
  return { listed: dateKey < moved, may: dateKey <= moved, nowOn: now.offeringId };
}

/** Who may mark a lecture: its faculty member (unless someone stands in), the one standing in, or the department's HOD. */
export async function lectureFor(c: Caller, lectureId: string, mode: "read" | "mark") {
  const lecture = await db.lecture.findFirst({ where: { id: lectureId, schoolId: c.schoolId }, select: { ...LECTURE_SELECT, cancelledAt: true, offering: { select: { ...LECTURE_SELECT.offering.select, termId: true, courseId: true } } } });
  if (!lecture) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const own = (lecture.substituteMembershipId ?? teacherOfLecture(lecture)) === c.membershipId;
  // The course's teacher of today reads the lectures of whoever taught it before, whose they stay.
  const reads = c.role === "ADMIN" || c.role === "PRINCIPAL" || (lecture.facultyMembershipId !== null && lecture.offering.facultyMembershipId === c.membershipId);
  const hod = c.role === "HOD" && (await headsDepartment(c, lecture.offering.course.scheme.programme.departmentId));
  if (!own && !hod && !(reads && mode === "read")) throw new AccessError("academics.refuseNotYours");
  return { lecture, canMark: own || hod };
}

/** Holds the students' forms of the term that are not sent yet until this transaction ends (markLecture says why). */
export async function holdForms(tx: typeof db, schoolId: string, termId: string, students: string[]): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "ExamForm" WHERE "schoolId" = ${schoolId} AND "status" = ANY(${[...NOT_SENT]}) AND "studentMembershipId" = ANY(${students}) AND "sessionId" IN (SELECT "id" FROM "ExamSession" WHERE "schoolId" = ${schoolId} AND "termId" = ${termId} AND "kind" = 'REGULAR') ORDER BY "id" FOR SHARE`;
}

/* ------------------------------------------- the classes added by hand */

/** The course a single class belongs to, for its teacher or the HOD; null where the reader is neither. */
export async function singleCourse(c: Caller, offeringId: string) {
  const o = await db.courseOffering.findFirst({ where: { id: offeringId, schoolId: c.schoolId }, select: { id: true, divisionId: true, facultyMembershipId: true, teachersBeforeJson: true, term: { select: { startsOn: true, endsOn: true } }, course: { select: { scheme: { select: { programme: { select: { departmentId: true, regulator: true } } } } } } } });
  if (!o) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const programme = o.course.scheme.programme;
  const mine = o.facultyMembershipId === c.membershipId || (c.role === "HOD" && (await headsDepartment(c, programme.departmentId)));
  return { id: o.id, divisionId: o.divisionId, teacher: o.facultyMembershipId, teachersBefore: o.teachersBeforeJson, term: o.term, law: programme.regulator === "BCI", mine };
}

/** The classes added by hand to a course's register and those recorded as not held, for its attendance page; `canAdd` for its teacher and the HOD, with the rooms and lab batches to choose from. */
export async function singleClassesOf(ctx: ActiveContext, offeringId: string): Promise<{ law: boolean; canAdd: boolean; term: { startsOn: string; endsOn: string }; items: LectureRow[]; notHeld: LectureRow[]; rooms: { id: string; name: string }[]; batches: { id: string; name: string }[] }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const o = await singleCourse(c, offeringId);
  const [rows, rooms, batches] = await Promise.all([
    db.lecture.findMany({ where: { schoolId: c.schoolId, offeringId: o.id, OR: [{ slotId: null, cancelledAt: null }, { cancelledAt: { not: null }, cancelReason: { not: null } }] }, select: { ...LECTURE_SELECT, cancelledAt: true }, orderBy: [{ dateKey: "desc" }, { startMinute: "asc" }, { id: "asc" }] }),
    o.mine ? db.room.findMany({ where: { schoolId: c.schoolId }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    o.mine && o.divisionId ? db.labBatch.findMany({ where: { schoolId: c.schoolId, divisionId: o.divisionId }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
  ]);
  return { law: o.law, canAdd: o.mine, term: o.term, items: await lectureRows(rows.filter((r) => !r.cancelledAt), c.membershipId), notHeld: await lectureRows(rows.filter((r) => r.cancelledAt), c.membershipId), rooms, batches };
}

/**
 * A class of one day put on a course's register by hand, to be marked and counted like any other (ACAD-14): an extra
 * lecture, tutorial or practical, a seminar, a tutorial test or a field visit; and, on a law course alone, a moot court
 * or a day of practical training (Rules of Legal Education 2008, rule 12). It stands on no weekly hour, and may fall on
 * a day the college is closed. Its teacher, room, division and students must be free at that time (refuseClassClash);
 * a moot court or a training day takes the place of the day's hours, and asks only that the course has no other class
 * marked then. Two at one hour are refused, so a form sent twice adds one class.
 */
export async function addSingleClass(ctx: ActiveContext, input: z.infer<typeof singleClassSaveSchema>): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const o = await singleCourse(c, input.offeringId);
  if (!o.mine) throw new AccessError("academics.refuseNotYours");
  if (isSingle(input.classKind) && !o.law) throw new RuleRefusal("academics.refuseSingleNotLaw", 422, undefined, "offeringId");
  if (input.dateKey < o.term.startsOn || input.dateKey > o.term.endsOn) throw new RuleRefusal("academics.refuseSingleOutsideTerm", 422, undefined, "dateKey");
  const roomId = input.roomId ?? null;
  if (roomId && !(await db.room.findFirst({ where: { id: roomId, schoolId: c.schoolId }, select: { id: true } }))) throw new RuleRefusal("academics.refuseUnknownRoom", 422, undefined, "roomId");
  const labBatchId = input.labBatchId ?? null;
  if (labBatchId && (input.classKind !== "LAB" || !o.divisionId || !(await db.labBatch.findFirst({ where: { id: labBatchId, schoolId: c.schoolId, divisionId: o.divisionId }, select: { id: true } })))) throw new RuleRefusal("streamRecords.refuseBatch", 422, undefined, "labBatchId");
  // Whose class it is on a day before the course changed hands.
  // A batch that has a teacher of its own on the timetable has them for its extra class too.
  const ofBatch = labBatchId ? await db.offeringSlot.findMany({ where: { offeringId: o.id, labBatchId }, select: { facultyMembershipId: true, teachersBeforeJson: true, offering: { select: { teachersBeforeJson: true } } } }) : [];
  const takers = new Set(ofBatch.map((s) => hourTeacherOn(s, input.dateKey)));
  const facultyMembershipId = takers.size === 1 ? [...takers][0]! : earlierTeacherOn(o.teachersBefore, input.dateKey);
  const entry = { schoolId: c.schoolId, offeringId: o.id, dateKey: input.dateKey, startMinute: input.startMinute, endMinute: input.endMinute, kind: input.classKind, roomId, labBatchId };
  // The day's other classes, made from the timetable, so that the check reads them all.
  if (!isSingle(input.classKind) && input.dateKey >= todayKey(c.timeZone)) await ensureLecturesForDay(c.schoolId, input.dateKey);
  const unmarkedStand = await unmarkedHoursStand(c, input.dateKey);
  const id = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await lockClassDay(tx, entry);
    // An hour of the weekly timetable stands aside until it is marked: only marked classes count.
    await refuseSingleOverlap(tx, entry);
    if (!isSingle(input.classKind)) await refuseClassClash(tx, { ...entry, teacher: facultyMembershipId ?? o.teacher }, unmarkedStand);
    return (await tx.lecture.create({ data: { ...entry, facultyMembershipId }, select: { id: true } })).id;
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.lecture.single", targetType: "Lecture", targetId: id, meta: { offeringId: o.id, dateKey: input.dateKey, kind: input.classKind } });
  await tellClass(c, { id, ...entry }, "ADDED");
  return { id };
}

/** One added by mistake taken off the register: its marks count no more. Refused once a marked student's exam form is in, as their marks are fixed by then. */
export async function removeSingleClass(ctx: ActiveContext, lectureId: string): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const { lecture, canMark } = await lectureFor(c, lectureId, "mark");
  if (!canMark || lecture.slotId !== null) throw new RuleRefusal("academics.refuseNotSingle", 409);
  const changed = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    // The class first, so no mark is written between the reading of its marks and its going.
    const { count } = await tx.lecture.updateMany({ where: { id: lectureId, cancelledAt: null }, data: { cancelledAt: new Date() } });
    if (!count) return false;
    const marked = (await tx.lectureAttendance.findMany({ where: { lectureId }, select: { studentMembershipId: true } })).map((m) => m.studentMembershipId).sort();
    await holdForms(tx, c.schoolId, lecture.offering.termId, marked);
    if ((await closedStudents(tx, c, lecture.offering.termId, lecture.dateKey, marked)).size) throw new RuleRefusal("academics.refuseSingleFormSent", 409);
    return true;
  });
  if (changed) await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.lecture.singleRemove", targetType: "Lecture", targetId: lectureId, meta: { offeringId: lecture.offeringId, dateKey: lecture.dateKey, kind: lecture.kind } });
  if (changed) await tellClass(c, lecture, "NOT_HELD");
  return { changed };
}

export async function lectureSheet(ctx: ActiveContext, lectureId: string): Promise<LectureSheet> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD", "ADMIN", "PRINCIPAL"]);
  const { lecture, canMark } = await lectureFor(c, lectureId, "read");
  const [all, marks, term] = await Promise.all([
    db.courseRegistration.findMany({ where: { offeringId: lecture.offeringId, student: studyingOn(lecture.dateKey) }, select: { studentMembershipId: true, status: true, registeredAt: true, student: { select: { courseRegistrations: onCourse(lecture), user: { select: { name: true, preferredName: true } }, academicSeat: { select: { divisionId: true, programme: { select: { attendanceThreshold: true } } } }, enrollments: { where: { status: "ACTIVE", class: { division: { isNot: null } } }, select: { rollNumber: true, class: { select: { division: { select: { id: true } } } } } } } } } }),
    db.lectureAttendance.findMany({ where: { lectureId }, select: { studentMembershipId: true, status: true } }),
    db.courseOffering.findUniqueOrThrow({ where: { id: lecture.offeringId }, select: { termId: true, course: { select: { scheme: { select: { programme: { select: { attendanceThreshold: true, regulator: true, level: true } } } } } } } }),
  ]);
  const statusBy = new Map(marks.map((m) => [m.studentMembershipId, m.status]));
  const places = new Map(all.map((r) => [r.studentMembershipId, placeOf(r, lecture.dateKey, c.timeZone)]));
  const regs = all.filter((r) => places.get(r.studentMembershipId)?.listed || (places.get(r.studentMembershipId) && statusBy.has(r.studentMembershipId)));
  // A batch's lecture lists the batch's students alone (stream records, 5 Oct 2026).
  const inBatch = lecture.labBatchId ? await batchMemberIds(lecture.labBatchId, lecture.dateKey) : null;
  const rows = await attendanceRows(c.schoolId, term.termId, { offeringIds: [...new Set([lecture.offeringId, ...regs.map((r) => places.get(r.studentMembershipId)?.nowOn).filter((x): x is string => Boolean(x))])] });
  // Theory and practical judged apart: this register's own kind of class, its percentage and its rule.
  const kind = classKind(lecture.kind);
  const percentBy = new Map(rows.map((r) => [r.studentMembershipId, r.parts ? (r.parts.find((p) => p.kind === kind)?.percent ?? null) : r.percent]));
  const programme = term.course.scheme.programme;
  const split = attendanceByKind(programme, programme.attendanceThreshold);
  // Said up front (A3-journeys-7): a student whose form is in offers no mark, with the day it was sent; with every form in, no Save.
  const closed = await closedStudents(db, c, term.termId, lecture.dateKey, regs.map((r) => r.studentMembershipId));
  // Shown to whoever takes the register, not to the office that may only read it; the note marks nobody.
  const notes = canMark ? await absenceNotesOn(c.schoolId, regs.map((r) => r.studentMembershipId), lecture.dateKey) : null;
  const entries = regs
    .filter((r) => !inBatch || inBatch.has(r.studentMembershipId))
    .map((r) => {
      const e = r.student.enrollments.find((x) => x.class.division?.id === r.student.academicSeat?.divisionId);
      const absenceNote = notes?.get(r.studentMembershipId);
      return { studentMembershipId: r.studentMembershipId, name: nameOf(r.student.user), rollNumber: e?.rollNumber ?? null, status: (statusBy.get(r.studentMembershipId) ?? null) as "PRESENT" | null, percent: percentBy.get(r.studentMembershipId) ?? null, ...(closed.has(r.studentMembershipId) ? { closed: { sentOn: closed.get(r.studentMembershipId) ?? null } } : {}), ...(absenceNote ? { absenceNote } : {}) };
    })
    .sort((a, b) => (a.rollNumber ?? 9999) - (b.rollNumber ?? 9999) || a.name.localeCompare(b.name));
  const today = todayKey(c.timeZone);
  const frozen = entries.length > 0 && entries.every((e) => e.closed);
  const cancelled = lecture.cancelledAt !== null;
  return { lecture: (await lectureRows([lecture], c.membershipId))[0]!, cancelled, canCancel: canMark && (!cancelled || lecture.cancelReason !== null), canWriteTopic: canMark && !cancelled && lecture.dateKey <= today, threshold: split ? (kind === "PRACTICAL" ? split.practical : split.theory) : programme.attendanceThreshold, canMark: canMark && lecture.dateKey <= today && !lecture.cancelledAt && !frozen, frozen, entries };
}

/**
 * What was taught, and as what kind of class, written over what the form was drawn with. Where somebody else has
 * written another topic since, theirs stays and is answered (`topicKept`). A practical stays one and a theory hour
 * stays theory, as each counts in a percentage of its own; a moot court and a training day stay what they are.
 */
export async function writeTaught(tx: Pick<typeof db, "lecture">, lectureId: string, taught: LectureTaught): Promise<{ changed: boolean; topicKept?: string }> {
  const topic = taught.topic || null;
  const { was } = taught;
  if (topic === was.topic && taught.classKind === was.classKind) return { changed: false };
  const theory = (k: string) => (TAUGHT_AS_KINDS as readonly string[]).includes(k);
  if (taught.classKind !== was.classKind && !(theory(taught.classKind) && theory(was.classKind))) throw new RuleRefusal("academics.refuseTaughtKind", 422, undefined, "classKind");
  const { count } = await tx.lecture.updateMany({ where: { id: lectureId, cancelledAt: null, topic: was.topic, kind: was.classKind }, data: { topic, kind: taught.classKind } });
  if (count) return { changed: true };
  const now = await tx.lecture.findUniqueOrThrow({ where: { id: lectureId }, select: { topic: true, kind: true } });
  return now.topic === topic && now.kind === taught.classKind ? { changed: false } : { changed: false, topicKept: now.topic ?? "" };
}

/**
 * A lecture's marks. Replay-safe by clientId: a batch already recorded
 * answers what stands and writes nothing. Students not registered on the
 * offering are refused; a lecture in the future cannot be marked. A student
 * the mark first takes under the line is told (once a week at most).
 * A student whose exam form is in keeps what stands (closedStudents): the rest of
 * the batch is written, and `closedKept` says how many of the sent marks were left
 * out for it. A batch of such students alone is refused.
 *
 * COST (load campaign LOAD-2, 4 October 2026). This is the busiest write of a
 * college's day, and every query outside a transaction is a transaction of its
 * own with the tenant settings (db.ts), so the replay check, the registration
 * and freeze checks, the earlier marks, the writes and the counts run in ONE
 * tenant transaction, the writes as one insert and at most one update per
 * status whatever the batch's size. Only an ABSENT can take a student under
 * the line (a PRESENT or LATE never lowers a percentage, and a mark never moves
 * a threshold), so the percentages are read only for this batch's absentees,
 * once, after the write; where each stood before is that figure with this
 * lecture's earlier mark put back. A batch of all-present reads no percentage.
 */
export async function markLecture(ctx: ActiveContext, lectureId: string, input: { clientId: string; entries: { studentMembershipId: string; status: "PRESENT" | "ABSENT" | "LATE" }[]; taught?: LectureTaught }): Promise<{ lectureId: string; present: number; absent: number; late: number; replay: boolean; noticesSent: number; closedKept?: number; topicKept?: string }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const { lecture } = await lectureFor(c, lectureId, "mark");
  // One mark per student; a student named twice keeps the last, as the one-by-one upserts did.
  const statusOf = new Map(input.entries.map((e) => [e.studentMembershipId, e.status]));
  // In one order whoever sends them: two saves of one lecture that list its students differently would each hold a row the other waits for.
  const sent = [...statusOf.keys()].sort();
  type Tx = typeof db;
  const counts = async (tx: Tx) => {
    const rows = await tx.lectureAttendance.groupBy({ by: ["status"], where: { lectureId }, _count: { _all: true } });
    const n = (s: string) => rows.find((r) => r.status === s)?._count._all ?? 0;
    return { present: n("PRESENT"), absent: n("ABSENT"), late: n("LATE") };
  };
  const standing = async (tx: Tx) => new Map((await tx.lectureAttendance.findMany({ where: { lectureId, studentMembershipId: { in: sent } }, select: { studentMembershipId: true, status: true } })).map((r) => [r.studentMembershipId, r.status]));
  const closedNow = (tx: Tx) => closedStudents(tx, c, lecture.offering.termId, lecture.dateKey, sent);
  // Those whose sent mark is not what stands: one sent as it stands was not left out.
  const keptOf = (closed: Map<string, string | null>, prior: Map<string, string>) => sent.filter((s) => closed.has(s) && prior.get(s) !== statusOf.get(s));
  const written = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    if (await tx.lectureAttendance.findFirst({ where: { lectureId, clientId: input.clientId }, select: { id: true } })) return { replay: true as const, tally: await counts(tx), prior: new Map<string, string>(), students: [] as string[], elsewhere: [] as string[], kept: keptOf(await closedNow(tx), await standing(tx)), topicKept: undefined };
    // Held until the marks are in: a class being recorded as not held this moment is waited for, and then read so.
    const [row] = await tx.$queryRaw<{ cancelledAt: Date | null }[]>`SELECT "cancelledAt" FROM "Lecture" WHERE "id" = ${lectureId} FOR NO KEY UPDATE`;
    if (lecture.cancelledAt || row?.cancelledAt) throw new RuleRefusal("academics.refuseCancelled", 409);
    if (lecture.dateKey > todayKey(c.timeZone)) throw new RuleRefusal("academics.refuseFutureLecture", 409);
    const places = new Map((await tx.courseRegistration.findMany({ where: { offeringId: lecture.offeringId, student: studyingOn(lecture.dateKey), studentMembershipId: { in: sent } }, select: { studentMembershipId: true, status: true, registeredAt: true, student: { select: { courseRegistrations: onCourse(lecture) } } } })).map((r) => [r.studentMembershipId, placeOf(r, lecture.dateKey, c.timeZone)]));
    if (sent.some((s) => !places.get(s)?.may)) throw new RuleRefusal("academics.refuseNotRegistered", 422, undefined, "entries");
    if (lecture.labBatchId) {
      const members = new Set((await tx.labBatchMember.findMany({ where: { batchId: lecture.labBatchId, studentMembershipId: { in: sent }, ...memberOn(lecture.dateKey) }, select: { studentMembershipId: true } })).map((m) => m.studentMembershipId));
      if (sent.some((s) => !members.has(s))) throw new RuleRefusal("streamRecords.refuseNotInBatch", 422, undefined, "entries");
    }
    // The forms not yet sent, or refused and so to be sent again, are held until these marks are written: one being sent this moment is waited for and then
    // read as sent, and one sent after waits for us and reads these marks (submitForm).
    await holdForms(tx, c.schoolId, lecture.offering.termId, sent);
    const closed = await closedNow(tx);
    const students = sent.filter((s) => !closed.has(s));
    if (!students.length) throw new RuleRefusal("academics.refuseAttendanceFrozen", 409);
    const prior = await standing(tx);
    const fresh = students.filter((s) => !prior.has(s));
    const created = fresh.length ? (await tx.lectureAttendance.createMany({ data: fresh.map((s) => ({ schoolId: c.schoolId, lectureId, studentMembershipId: s, status: statusOf.get(s)!, markedByMembershipId: c.membershipId, clientId: input.clientId })), skipDuplicates: true })).count : 0;
    // Rows that already stood with another mark — and, should another device have written one since the read above,
    // every row. A row whose mark is unchanged keeps its first marker and its batch's clientId (TA-300), so a
    // re-mark names only what it changed and a late replay of the first batch is still known as one.
    const toUpdate = created === fresh.length ? students.filter((s) => prior.has(s) && prior.get(s) !== statusOf.get(s)) : students;
    const markedAt = new Date();
    for (const status of ["PRESENT", "ABSENT", "LATE"] as const) {
      const ids = toUpdate.filter((s) => statusOf.get(s) === status);
      if (ids.length) await tx.lectureAttendance.updateMany({ where: { lectureId, studentMembershipId: { in: ids } }, data: { status, markedByMembershipId: c.membershipId, markedAt, clientId: input.clientId } });
    }
    const topicKept = input.taught ? (await writeTaught(tx, lectureId, input.taught)).topicKept : undefined;
    return { replay: false as const, tally: await counts(tx), topicKept, prior, students, elsewhere: students.map((s) => places.get(s)?.nowOn).filter((x): x is string => Boolean(x)), kept: keptOf(closed, prior) };
  });
  const { students } = written;
  const absentees = students.filter((s) => statusOf.get(s) === "ABSENT");
  const closedKept = { ...(written.kept.length ? { closedKept: written.kept.length } : {}), ...(written.topicKept !== undefined ? { topicKept: written.topicKept } : {}) };
  if (written.replay) return { lectureId, ...written.tally, replay: true, noticesSent: 0, ...closedKept };
  // A re-mark keeps what it replaced (TA-300): each changed student's id with the mark before and after, ids and codes only.
  const changes = students.filter((s) => written.prior.has(s) && written.prior.get(s) !== statusOf.get(s)).map((s) => ({ student: s, from: written.prior.get(s)!, to: statusOf.get(s)! }));
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.lecture.mark", targetType: "Lecture", targetId: lectureId, meta: { entries: students.length, absent: absentees.length, dateKey: lecture.dateKey, ...(changes.length ? { changes } : {}), ...(written.kept.length ? { closed: written.kept } : {}) } });
  if (!absentees.length) return { lectureId, ...written.tally, replay: false, noticesSent: 0, ...closedKept };
  const after = await attendanceRows(c.schoolId, lecture.offering.termId, { offeringIds: [...new Set([lecture.offeringId, ...written.elsewhere])], studentMembershipIds: absentees });
  // Told when this mark first takes them under the line: above it (or unmarked) before, under it now.
  const crossed = after.filter((r) => {
    if (r.eligible) return false;
    const was = written.prior.get(r.studentMembershipId);
    // Only the figure this lecture belongs to was different before.
    const mine = r.parts?.find((p) => p.kind === classKind(lecture.kind)) ?? r;
    const percentBefore = percentOf(mine.attended + (was && ATTENDED.includes(was) ? 1 : 0), mine.held - (was ? 0 : 1));
    return isEligible(percentBefore, mine.threshold, r.condoned) && (r.parts ?? []).every((p) => p === mine || isEligible(p.percent, p.threshold, r.condoned));
  });
  const noticesSent = await sendDefaulterNotices(c.schoolId, crossed);
  return { lectureId, ...written.tally, replay: false, noticesSent, ...closedKept };
}

/* ------------------------------------------------------------ condonation */

const CONDONATION_SELECT = {
  id: true,
  studentMembershipId: true,
  termId: true,
  offeringId: true,
  ground: true,
  note: true,
  documentFileId: true,
  status: true,
  createdAt: true,
  decidedAt: true,
  hodDecidedAt: true,
  decisionNote: true,
  term: { select: { name: true, endsOn: true } },
  student: { select: { userId: true, user: { select: { name: true, preferredName: true } }, academicSeat: { select: { programme: { select: { departmentId: true, regulator: true, level: true, department: { select: { condoneFloorPercent: true } } } } } } } },
} as const;
type CondonationRow = { id: string; studentMembershipId: string; termId: string; offeringId: string | null; ground: string; note: string; documentFileId: string | null; status: string; createdAt: Date; decidedAt: Date | null; hodDecidedAt: Date | null; decisionNote: string | null; term: { name: string; endsOn: string }; student: { userId: string; user: { name: string; preferredName: string | null }; academicSeat: { programme: { departmentId: string; regulator: string; level: string; department: { condoneFloorPercent: number } } } | null } };

/** The percentage a condonation is about: the offering's, or the lowest of the student's courses. */
async function percentFor(schoolId: string, r: { studentMembershipId: string; termId: string; offeringId: string | null }): Promise<number | null> {
  const course = r.offeringId ? (await coursesOfOfferings([r.offeringId])).get(r.offeringId) : undefined;
  // By the course: a student who changed division since the ask is read in the class they are in now.
  const rows = (await attendanceRows(schoolId, r.termId, { studentMembershipId: r.studentMembershipId })).filter((x) => !r.offeringId || x.courseId === course);
  const ps = rows.map((x) => x.lowest).filter((p): p is number => p !== null);
  return ps.length ? Math.min(...ps) : null;
}

/** What the student's council asks before a shortage is excused, and the student's percentage over all subjects; null where it asks nothing of the kind. */
async function councilFor(schoolId: string, r: CondonationRow, percent: number | null): Promise<NonNullable<Condonation["council"]> | null> {
  const rule = r.student.academicSeat ? condoneRule(r.student.academicSeat.programme) : null;
  if (!rule) return null;
  const overallPercent = (await overallPercents(schoolId, r.termId, r.term.endsOn, [r.studentMembershipId])).get(r.studentMembershipId) ?? null;
  return { ...rule, overallPercent, met: (percent === null || percent >= rule.subject) && (overallPercent === null || overallPercent >= rule.overall) };
}

/** Refuses an approval below what the student's council asks: nobody of the college may excuse it. */
async function assertCouncilMet(schoolId: string, r: CondonationRow, percent: number | null): Promise<void> {
  const council = await councilFor(schoolId, r, percent);
  if (!council) return;
  if (percent !== null && percent < council.subject) throw new RuleRefusal("academics.refuseBelowSubject", 409, { percent, needed: council.subject });
  if (council.overallPercent !== null && council.overallPercent < council.overall) throw new RuleRefusal("academics.refuseBelowOverall", 409, { overall: council.overallPercent, needed: council.overall });
}

async function condonationViews(schoolId: string, rows: CondonationRow[]): Promise<Condonation[]> {
  const offerings = await db.courseOffering.findMany({ where: { id: { in: rows.map((r) => r.offeringId).filter((x): x is string => Boolean(x)) } }, select: { id: true, course: { select: { code: true } } } });
  const codeBy = new Map(offerings.map((o) => [o.id, o.course.code]));
  const out: Condonation[] = [];
  for (const r of rows) {
    const percent = await percentFor(schoolId, r);
    const council = await councilFor(schoolId, r, percent);
    out.push({
      id: r.id,
      studentMembershipId: r.studentMembershipId,
      studentName: nameOf(r.student.user),
      termId: r.termId,
      termName: r.term.name,
      offeringId: r.offeringId,
      courseCode: r.offeringId ? (codeBy.get(r.offeringId) ?? null) : null,
      ground: r.ground as "MEDICAL",
      note: r.note,
      hasDocument: Boolean(r.documentFileId),
      documentFileId: r.documentFileId,
      status: r.status as "ASKED",
      percent,
      floor: r.student.academicSeat?.programme.department.condoneFloorPercent ?? 65,
      ...(council ? { council } : {}),
      createdAt: r.createdAt.toISOString(),
      decidedAt: (r.decidedAt ?? r.hodDecidedAt)?.toISOString() ?? null,
      decisionNote: r.decisionNote,
    });
  }
  return out;
}

/** The condonation desk: a student's own asks; an HOD's department's; what was forwarded to the principal; everything for the office (read). */
export async function listCondonations(ctx: ActiveContext, status: "OPEN" | "ALL" = "OPEN"): Promise<{ items: Condonation[]; canDecide: boolean }> {
  const c = await academicsCaller(ctx, ["STUDENT", "HOD", "PRINCIPAL", "ADMIN"]);
  return condonationsFor(c, status);
}

export async function condonationsFor(c: Caller, status: "OPEN" | "ALL"): Promise<{ items: Condonation[]; canDecide: boolean }> {
  let where: Record<string, unknown> = { schoolId: c.schoolId };
  if (c.role === "STUDENT") where = { ...where, studentMembershipId: c.membershipId };
  else if (c.role === "HOD") {
    // Every department the HOD heads (TA-275): the asks of a second department are theirs to decide too.
    const depts = await hodDepartments(c);
    where = { ...where, student: { academicSeat: { programme: { departmentId: { in: depts.length ? depts.map((d) => d.id) : ["-"] } } } }, ...(status === "OPEN" ? { status: "ASKED" } : {}) };
  } else if (c.role === "PRINCIPAL") where = { ...where, ...(status === "OPEN" ? { status: "FORWARDED" } : {}) };
  else if (status === "OPEN") where = { ...where, status: { in: ["ASKED", "FORWARDED"] } };
  const rows = await db.attendanceCondonation.findMany({ where, select: CONDONATION_SELECT, orderBy: { createdAt: "desc" }, take: 200 });
  return { items: await condonationViews(c.schoolId, rows), canDecide: c.role === "HOD" || c.role === "PRINCIPAL" };
}

/** A student asks for their shortfall to be condoned, with a ground and (optionally) a document — a stored file of theirs or an upload ticket, spent here. */
export async function askCondonation(ctx: ActiveContext, input: { termId: string; offeringId: string | null; ground: string; note: string; documentFileId: string | null }, stored: { fileId?: string | null } = {}): Promise<Condonation> {
  const c = await academicsCaller(ctx, ["STUDENT"]);
  const term = await db.academicTerm.findFirst({ where: { id: input.termId, schoolId: c.schoolId }, select: { id: true, name: true } });
  if (!term) throw new RuleRefusal("academics.refuseUnknownTerm", 422, undefined, "termId");
  if (input.offeringId && !(await db.courseRegistration.findFirst({ where: { offeringId: input.offeringId, studentMembershipId: c.membershipId, termId: term.id, status: "REGISTERED" }, select: { id: true } }))) throw new RuleRefusal("academics.refuseNotRegistered", 422, undefined, "offeringId");
  // The course's own ask, whichever division's class it was made in.
  const ofCourse = input.offeringId ? (await db.courseOffering.findMany({ where: { schoolId: c.schoolId, termId: term.id, course: { offerings: { some: { id: input.offeringId } } } }, select: { id: true } })).map((o) => o.id) : null;
  const open = await db.attendanceCondonation.findFirst({ where: { studentMembershipId: c.membershipId, termId: term.id, offeringId: ofCourse ? { in: ofCourse } : null, status: { in: ["ASKED", "FORWARDED"] } }, select: { id: true } });
  if (open) throw new RuleRefusal("academics.refuseAlreadyAsked", 409);
  let documentFileId = stored.fileId ?? null;
  if (!documentFileId && input.documentFileId) {
    const spent = await db.uploadTicket.updateMany({ where: { fileId: input.documentFileId, userId: c.userId, consumedAt: null }, data: { consumedAt: new Date() } });
    if (spent.count === 0) throw new RuleRefusal("academics.refuseTicket", 422, undefined, "documentFileId");
    documentFileId = input.documentFileId;
  }
  const row = await db.attendanceCondonation.create({ data: { schoolId: c.schoolId, studentMembershipId: c.membershipId, termId: term.id, offeringId: input.offeringId, ground: input.ground, note: input.note, documentFileId }, select: CONDONATION_SELECT });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.condonation.ask", targetType: "AttendanceCondonation", targetId: row.id, meta: { termId: term.id, offeringId: input.offeringId, ground: input.ground, document: Boolean(documentFileId) } });
  const dept = row.student.academicSeat?.programme.departmentId;
  const head = dept ? await db.department.findUnique({ where: { id: dept }, select: { hodMembershipId: true } }) : null;
  const hod = head?.hodMembershipId ? await db.membership.findUnique({ where: { id: head.hodMembershipId }, select: { userId: true } }) : null;
  if (hod) await notify({ userId: hod.userId, schoolId: c.schoolId, kind: "ATTENDANCE", titleKey: "academics.notifyCondonationAskTitle", bodyKey: "academics.notifyCondonationAskBody", bodyVars: { name: nameOf(row.student.user), term: term.name }, url: "/hod/condonations" });
  return (await condonationViews(c.schoolId, [row]))[0]!;
}

/**
 * The HOD decides an ask from their department: approves when the
 * percentage is at or above the department's floor (and, where the council
 * asks a figure in the subject and over all subjects, both are met), forwards to the
 * principal otherwise (or by choice), or refuses. The principal approves or
 * refuses what was forwarded, and approves nothing the council's rule does not
 * allow either. The student is told; every step is audited.
 */
export async function decideCondonation(ctx: ActiveContext, id: string, input: { decision: "APPROVE" | "FORWARD" | "REFUSE"; note: string }): Promise<Condonation> {
  const c = await academicsCaller(ctx, ["HOD", "PRINCIPAL"]);
  const row = await db.attendanceCondonation.findFirst({ where: { id, schoolId: c.schoolId }, select: CONDONATION_SELECT });
  if (!row) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  let next: string;
  const data: Record<string, unknown> = { decisionNote: input.note || null };
  if (c.role === "HOD") {
    // The student's department, if the HOD heads it among theirs (TA-275).
    const dept = (await hodDepartments(c)).find((d) => d.id === row.student.academicSeat?.programme.departmentId);
    if (!dept) throw new AccessError("academics.refuseOtherDepartment");
    if (row.status !== "ASKED") throw new RuleRefusal("academics.refuseDecided", 409);
    if (input.decision === "APPROVE") {
      const percent = await percentFor(c.schoolId, row);
      // The council's rule first: below it there is nothing to send on to the principal.
      await assertCouncilMet(c.schoolId, row, percent);
      if (percent !== null && percent < dept.condoneFloorPercent) throw new RuleRefusal("academics.refuseBelowFloor", 409, { floor: dept.condoneFloorPercent });
      next = "HOD_APPROVED";
    } else next = input.decision === "FORWARD" ? "FORWARDED" : "REFUSED";
    Object.assign(data, { hodDecidedByUserId: c.userId, hodDecidedAt: new Date() }, next === "FORWARDED" ? {} : { decidedByUserId: c.userId, decidedAt: new Date() });
  } else {
    if (row.status !== "FORWARDED") throw new RuleRefusal("academics.refuseDecided", 409);
    if (input.decision === "FORWARD") throw new RuleRefusal("academics.refuseDecided", 409);
    if (input.decision === "APPROVE") await assertCouncilMet(c.schoolId, row, await percentFor(c.schoolId, row));
    next = input.decision === "APPROVE" ? "PRINCIPAL_APPROVED" : "REFUSED";
    Object.assign(data, { decidedByUserId: c.userId, decidedAt: new Date() });
  }
  const moved = await db.attendanceCondonation.updateMany({ where: { id, status: row.status }, data: { ...data, status: next } });
  if (!moved.count) throw new RuleRefusal("academics.refuseDecided", 409);
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: `academics.condonation.${next === "FORWARDED" ? "forward" : next === "REFUSED" ? "refuse" : "approve"}`, targetType: "AttendanceCondonation", targetId: id, meta: { by: c.role, status: next } });
  const vars = { term: row.term.name };
  if (next === "FORWARDED") {
    const principals = await db.membership.findMany({ where: { schoolId: c.schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null }, select: { userId: true } });
    for (const p of principals) await notify({ userId: p.userId, schoolId: c.schoolId, kind: "ATTENDANCE", titleKey: "academics.notifyCondonationForwardTitle", bodyKey: "academics.notifyCondonationAskBody", bodyVars: { name: nameOf(row.student.user), term: row.term.name }, url: "/admin/academics/condonations" });
  }
  const studentKey = next === "FORWARDED" ? "academics.notifyCondonationForwarded" : next === "REFUSED" ? "academics.notifyCondonationRefused" : "academics.notifyCondonationApproved";
  await notify({ userId: row.student.userId, schoolId: c.schoolId, kind: "ATTENDANCE", titleKey: studentKey, titleVars: vars, bodyKey: "academics.notifyCondonationBody", bodyVars: vars, url: "/student/academics" });
  const fresh = await db.attendanceCondonation.findUniqueOrThrow({ where: { id }, select: CONDONATION_SELECT });
  return (await condonationViews(c.schoolId, [fresh]))[0]!;
}


/**
 * A DAY'S LECTURES BY DEPARTMENT (the principal's college at a glance and the
 * operator's health view, 4 Oct 2026, the integration builder): for each
 * department, the lectures on the timetable that day (made from the timetable
 * on first read, as everywhere else here), how many were marked, and the
 * present and absent marks across them. Computed on read; plain client — the
 * caller has already bound the person and the college.
 */
export async function lectureDayByDepartment(schoolId: string, dateKey: string): Promise<{ departmentId: string; name: string; lectures: number; marked: number; present: number; absent: number; presentPercent: number | null }[]> {
  await ensureLecturesForDay(schoolId, dateKey);
  const [departments, lectures] = await Promise.all([
    db.department.findMany({ where: { schoolId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.lecture.findMany({
      where: { schoolId, dateKey, cancelledAt: null },
      select: { offering: { select: { course: { select: { scheme: { select: { programme: { select: { departmentId: true } } } } } } } }, attendance: { select: { status: true } } },
    }),
  ]);
  const by = new Map(departments.map((d) => [d.id, { departmentId: d.id, name: d.name, lectures: 0, marked: 0, present: 0, absent: 0 }]));
  for (const l of lectures) {
    const row = by.get(l.offering.course.scheme.programme.departmentId);
    if (!row) continue;
    row.lectures += 1;
    if (l.attendance.length > 0) row.marked += 1;
    for (const a of l.attendance) {
      if (a.status === "ABSENT") row.absent += 1;
      else row.present += 1;
    }
  }
  return [...by.values()].map((r) => ({ ...r, presentPercent: r.present + r.absent > 0 ? Math.round((r.present / (r.present + r.absent)) * 1000) / 10 : null }));
}

/* ------------------------------------- the excused, for the Bar Council */

/** Whether the college teaches a law degree, whose excused students the Bar Council is sent. */
export const hasLawDegree = async (schoolId: string): Promise<boolean> => (await db.programme.count({ where: { schoolId, regulator: "BCI", level: { in: [...FIRST_DEGREE_LEVELS] } } })) > 0;

export type ExcusedRow = { studentMembershipId: string; name: string; prn: string | null; programmeCode: string; courseCode: string; courseName: string; percent: number | null; overallPercent: number | null; ground: string; decisionNote: string | null; decidedBy: string | null; decidedAt: Date | null; counts: boolean };

/**
 * The law students whose shortage was excused in a term, course by course, for the list the college sends to the
 * Bar Council (Rules of Legal Education 2008, rule 12; the owner, 22 December 2026). `counts` is false for an
 * excuse given below the rule, which no longer lets a form be sent. The student's own words and document are not on
 * it: the ground and the decider's note are.
 */
export async function excusedForCouncil(ctx: ActiveContext, termId?: string): Promise<{ law: boolean; terms: { id: string; name: string }[]; term: { id: string; name: string } | null; rows: ExcusedRow[] }> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL"]);
  const [law, terms, current] = await Promise.all([
    hasLawDegree(c.schoolId),
    db.academicTerm.findMany({ where: { schoolId: c.schoolId }, orderBy: { startsOn: "desc" }, select: { id: true, name: true } }),
    currentTerm(c.schoolId, todayKey(c.timeZone)),
  ]);
  const term = terms.find((x) => x.id === (termId ?? current?.id)) ?? null;
  if (!law || !term) return { law, terms, term, rows: [] };
  const asks = await db.attendanceCondonation.findMany({ where: { schoolId: c.schoolId, termId: term.id, status: { in: ["HOD_APPROVED", "PRINCIPAL_APPROVED"] } }, orderBy: { createdAt: "asc" }, select: { ...CONDONATION_SELECT, hodDecidedByUserId: true, decidedByUserId: true, student: { select: { userId: true, user: { select: { name: true, preferredName: true } }, academicSeat: { select: { prn: true, programme: { select: { code: true, regulator: true, level: true } } } } } } } });
  const ofLaw = asks.flatMap((a) => (a.student.academicSeat && condoneRule(a.student.academicSeat.programme) ? [{ ...a, seat: a.student.academicSeat }] : []));
  if (!ofLaw.length) return { law: true, terms, term, rows: [] };
  const students = [...new Set(ofLaw.map((a) => a.studentMembershipId))];
  const [figures, overall, courseOf, deciders] = await Promise.all([
    attendanceRows(c.schoolId, term.id, { studentMembershipIds: students }),
    overallPercents(c.schoolId, term.id, ofLaw[0]!.term.endsOn, students),
    coursesOfOfferings(ofLaw.map((a) => a.offeringId)),
    db.user.findMany({ where: { id: { in: [...new Set(ofLaw.flatMap((a) => [a.decidedByUserId, a.hodDecidedByUserId]).filter((x): x is string => Boolean(x)))] } }, select: { id: true, name: true, preferredName: true } }),
  ]);
  const seen = new Set<string>();
  const rows = ofLaw.flatMap((a) =>
    figures
      .filter((f) => f.studentMembershipId === a.studentMembershipId && (!a.offeringId || courseOf.get(a.offeringId) === f.courseId) && f.percent !== null && f.percent < f.threshold)
      .flatMap((f): ExcusedRow[] => {
        const key = `${f.studentMembershipId}|${f.offeringId}`;
        if (seen.has(key)) return [];
        seen.add(key);
        const decider = deciders.find((u) => u.id === (a.decidedByUserId ?? a.hodDecidedByUserId));
        return [{ studentMembershipId: f.studentMembershipId, name: f.name, prn: a.seat.prn, programmeCode: a.seat.programme.code, courseCode: f.courseCode, courseName: f.courseName, percent: f.percent, overallPercent: overall.get(f.studentMembershipId) ?? null, ground: a.ground, decisionNote: a.decisionNote, decidedBy: decider ? nameOf(decider) : null, decidedAt: a.decidedAt ?? a.hodDecidedAt, counts: f.condoned }];
      }),
  );
  return { law: true, terms, term, rows: rows.sort((a, b) => a.programmeCode.localeCompare(b.programmeCode) || a.name.localeCompare(b.name) || a.courseCode.localeCompare(b.courseCode)) };
}
