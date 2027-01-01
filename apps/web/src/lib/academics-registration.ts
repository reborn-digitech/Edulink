import "server-only";
import type { Prisma } from "@prisma/client";
import type { z } from "zod";
import { exitCreditsEntered, registrationTenths, type AttendAgainList, type NotRegistered, type OfferingOpen, type lateRegistrationsSchema, type RegistrationView, type SeatSaved } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { notify } from "./notify";
import { addDaysToKey, dateKeyInZone, isoToDisplayDate, todayKey } from "./dates";
import { isModuleOn } from "./modules";
import { academicsCaller, academicsSettings, currentTerm, divisionNames, fromOutside, nameOf, readExitPoints, readOpenTo, readPassingRules, SEATED_NOW, termView, type Caller } from "./academics";
import { creditsForPhones, creditTenthsOf, slotKey } from "./academics-rules";
import { carryMarks } from "./academics-assessment";
import { attendedAgain, barsStanding, EVER_SHORT } from "./attendance-bars";
import { passedSoFar } from "./exam-cell-after";
import { formCourses } from "./exam-cell";
import { courseStandings, passedIn } from "./exam-cell-academics";
import { backlogLapsed } from "./exam-cell-rules";
import { attendAgainOf, collegeDayOf, myAttendAgain } from "./exam-old-papers";
import { paperLimits, sittingKey } from "./marks-carry";
import { collegeZone } from "./on-the-rolls";
import { minorsOf, trackCoursesOf } from "./track-credits";
import type { ActiveContext } from "./session";

/**
 * COURSE REGISTRATION (the college's academics, 4 October 2026).
 *
 * Each term a student registers on the offerings of their scheme and
 * semester: every CORE course of it (required, and added for them), and the
 * electives, minors, honours and open courses they choose, within the
 * scheme's credits for a term (passingRules.minTermCredits and
 * maxTermCredits). An offering for another division is not theirs; a full
 * one, or one whose hour clashes with another they chose, is refused.
 *
 * THE WINDOW. Registration is open between the term's registrationOpensOn
 * and registrationClosesOn (school-local days, inclusive). Outside it, only
 * a late registration the principal approved opens it, for that student and
 * term, until the day it names. The office may register on a student's
 * behalf, inside the same window or the same approval. A choice is the whole
 * set: sending it again changes nothing; leaving an offering out drops it
 * (the row stays, DROPPED, so lectures already marked keep their owner).
 *
 * A SUBJECT BARRED FOR ATTENDANCE IS ATTENDED AGAIN (the owner, 23 December
 * 2026: "Classes again"): the term's classes of it, of any division and
 * semester, are offered beside the student's own courses. None is chosen for
 * them, core or not, and its credits are not counted against the term's, as a
 * full term would otherwise shut the only way. A clash of hours and a full
 * class are refused as for any course.
 *
 * A COURSE OPENED TO OTHERS (ACAD-08, 24 December 2026). An offering may be opened to students of other programmes
 * and years (`openToJson`), with a number of seats for those from other programmes. It is offered beside their own
 * courses, never required, and its credits count in the term's. For a student of another programme it is written as
 * an OPEN course, whatever it is in its own: a CORE row would be asked of them before their degree.
 *
 * A COURSE TO BE PASSED FIRST (`Course.neededCourseId`) is asked of what a student chooses: a core course of their own
 * semester is not held back by it, as who may go on to a semester with an old paper is the university's rule. A result
 * of another scheme counts by the course's code. Where the student passed it before results were kept here, the
 * office says so (`neededPassed`), under its own name in the log.
 *
 * A COURSE PASSED ALREADY is not asked again (29 December 2026): a core course taken early, or passed before the student
 * repeats its semester, is neither required nor on the list, and the view names it (`passedAlready`); a second paper the
 * student stays away from would take the pass back. Its credits come off the term's least. One they are registered on
 * all the same stays listed, theirs to leave; one passed by this very registration stands as it was.
 *
 * A COURSE TAKEN FOR A MINOR, HONOURS OR THE RESEARCH YEAR (ACAD-07, 29 December 2026) is ticked as such by the student or the
 * office, once the office has put the student on that track and its first semester has come. Its credits are beyond the
 * ordinary degree, so the term's least and most do not count them, as those of a class attended again. A core course is the
 * degree's own, in whatever semester it is taken, and cannot be one: only the research year, which is of the degree, may have it. A caller that says nothing of tracks leaves each course as it was.
 *
 * A CHANGE OF CLASS WITHIN A COURSE keeps what the student has done in it
 * (22 December 2026), whether they register again or the office moves their
 * seat: the attendance is read over both classes (attendanceRows) and the
 * test marks are copied by `carryMarks`.
 */

type Subject = { membershipId: string; name: string };

async function subjectOf(c: Caller, studentMembershipId?: string): Promise<Subject> {
  if (c.role === "STUDENT") {
    if (studentMembershipId && studentMembershipId !== c.membershipId) throw new AccessError("access.wrongRoleForThisAction");
    const me = await db.membership.findUniqueOrThrow({ where: { id: c.membershipId }, select: { user: { select: { name: true, preferredName: true } } } });
    return { membershipId: c.membershipId, name: nameOf(me.user) };
  }
  if (!studentMembershipId) throw new RuleRefusal("academics.refuseNotStudent", 422, undefined, "studentMembershipId");
  const m = await db.membership.findFirst({ where: { id: studentMembershipId, schoolId: c.schoolId, role: "STUDENT", status: "ACTIVE" }, select: { id: true, user: { select: { name: true, preferredName: true } } } });
  if (!m) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  return { membershipId: m.id, name: nameOf(m.user) };
}

/** Whether registration is open for this student and term today, and until when a late one runs. */
async function windowOf(schoolId: string, studentMembershipId: string, term: { id: string; registrationOpensOn: string; registrationClosesOn: string }, today: string): Promise<{ open: boolean; lateUntil: string | null }> {
  if (today >= term.registrationOpensOn && today <= term.registrationClosesOn) return { open: true, lateUntil: null };
  const late = await db.lateRegistration.findFirst({ where: { schoolId, studentMembershipId, termId: term.id, status: "APPROVED", openUntil: { gte: today } }, orderBy: { openUntil: "desc" }, select: { openUntil: true } });
  return late && today >= term.registrationOpensOn ? { open: true, lateUntil: late.openUntil } : { open: false, lateUntil: null };
}

async function viewFor(c: Caller, subject: Subject, termId?: string): Promise<RegistrationView> {
  const today = todayKey(c.timeZone);
  const seat = await db.studentProgramme.findUnique({
    where: { studentMembershipId: subject.membershipId },
    select: { programmeId: true, schemeId: true, semester: true, yearOfStudy: true, divisionId: true, prn: true, status: true, programme: { select: { code: true, name: true, exitPoints: true } }, scheme: { select: { name: true, passingRules: true } } },
  });
  const term = termId ? await db.academicTerm.findFirst({ where: { id: termId, schoolId: c.schoolId } }) : await currentTerm(c.schoolId, today);
  const roll = seat?.divisionId ? await db.enrollment.findFirst({ where: { studentMembershipId: subject.membershipId, status: "ACTIVE", class: { division: { id: seat.divisionId } } }, select: { rollNumber: true, class: { select: { name: true } } } }) : null;
  const empty: RegistrationView = { studentMembershipId: subject.membershipId, name: subject.name, programme: null, term: term ? termView(term, today) : null, open: false, lateUntil: null, minCredits: 0, maxCredits: 0, chosenCredits: 0, offerings: [], exitPoints: [], creditsEarned: 0 };
  if (!seat || seat.status !== "ACTIVE") return empty;
  const rules = readPassingRules(seat.scheme.passingRules);
  const programme = { code: seat.programme.code, name: seat.programme.name, schemeName: seat.scheme.name, semester: seat.semester, yearOfStudy: seat.yearOfStudy, divisionName: roll?.class.name ?? null, rollNumber: roll?.rollNumber ?? null, prn: seat.prn };
  if (!term) return { ...empty, programme, minCredits: rules.minTermCredits, maxCredits: rules.maxTermCredits, exitPoints: readExitPoints(seat.programme.exitPoints).filter(exitCreditsEntered) };
  const [listed, mine, window, attendAgain, tracks, minors] = await Promise.all([
    listFor(c.schoolId, term.id, subject.membershipId, seat, today),
    db.courseRegistration.findMany({ where: { studentMembershipId: subject.membershipId, termId: term.id }, select: { offeringId: true, status: true, withdrawnAt: true, trackId: true, offering: { select: { course: { select: { code: true, name: true } } } } } }),
    windowOf(c.schoolId, subject.membershipId, term, today),
    myAttendAgain(c.schoolId, today, term, subject.membershipId),
    tracksBegun(c.schoolId, subject.membershipId, seat),
    minorsOf(c.schoolId, subject.membershipId),
  ]);
  const earlier = tracks.length ? (await trackCoursesOf(c.schoolId, [subject.membershipId])).get(subject.membershipId)!.of : null;
  const trackOn = new Map(mine.filter((m) => m.status === "REGISTERED").map((m) => [m.offeringId, m.trackId]));
  const trackOf = (o: Offered) => (trackOn.has(o.id) ? trackOn.get(o.id) : earlier?.get(o.courseId)) ?? null;
  const { own, opened, again, passed } = listed;
  const offerings = [...own, ...opened.map((o) => o.offering), ...again];
  const isAgain = new Set(again.map((o) => o.id));
  const openBy = new Map(opened.map((o) => [o.offering.id, o]));
  const chosen = new Set(mine.filter((m) => m.status === "REGISTERED").map((m) => m.offeringId));
  // Of two classes of a core course, one of them the class the student is on, either will do: the box is theirs to move.
  const sameCourse = (o: Offered) => own.some((x) => x.id !== o.id && x.courseId === o.courseId && (chosen.has(x.id) || chosen.has(o.id)));
  const leaves = mayGiveUp(term, today);
  const [faculty, divisions] = await Promise.all([
    db.membership.findMany({ where: { id: { in: offerings.map((o) => o.facultyMembershipId).filter((x): x is string => Boolean(x)) } }, select: { id: true, user: { select: { name: true, preferredName: true } } } }),
    divisionNames(offerings.map((o) => o.divisionId)),
  ]);
  const facultyBy = new Map(faculty.map((f) => [f.id, nameOf(f.user)]));
  const rows = offerings.map((o) => ({
    offeringId: o.id,
    courseCode: o.course.code,
    courseName: o.course.name,
    kind: storedKind(o, seat) as "CORE",
    ...creditsForPhones(creditTenthsOf(o.course)),
    facultyName: o.facultyMembershipId ? (facultyBy.get(o.facultyMembershipId) ?? null) : null,
    divisionName: o.divisionId ? (divisions.get(o.divisionId) ?? null) : null,
    seatsLeft: seatsLeft(o.capacity === null ? null : o.capacity - o._count.registrations, openBy.get(o.id)?.seatsLeft ?? null),
    chosen: chosen.has(o.id),
    required: isRequired(o, listed) && !sameCourse(o),
    ...(listed.passedEarlier.has(o.id) ? { passed: true } : {}),
    ...(isAgain.has(o.id) ? { again: true, semester: o.course.semester } : {}),
    ...(openBy.has(o.id) ? { openFrom: o.course.scheme.programme.name, semester: o.course.semester } : {}),
    ...(o.course.needed && !isRequired(o, listed) && !isAgain.has(o.id) ? { needs: { ...o.course.needed, passed: hasPassed(passed, o.course.needed) } } : {}),
    ...(leaves && chosen.has(o.id) && !isRequired(o, listed) ? { mayWithdraw: true } : {}),
    ...(!isRequired(o, listed) && trackOf(o) && !(storedKind(o, seat) === "CORE" && minors.has(trackOf(o)!)) ? { trackId: trackOf(o)! } : {}),
  }));
  const tenths = registrationTenths(rows, window.open, (r) => r.trackId !== undefined && minors.has(r.trackId));
  const sum = creditsForPhones(tenths.term);
  const trackSum = tenths.beside;
  const againSum = again.length ? creditsForPhones(tenths.again) : null;
  const earned = creditsForPhones(passed.earnedTenths);
  const withdrawn = mine.flatMap((m) => (m.withdrawnAt && m.status === "DROPPED" ? [{ offeringId: m.offeringId, courseCode: m.offering.course.code, courseName: m.offering.course.name, on: dateKeyInZone(m.withdrawnAt, c.timeZone) }] : [])).sort((a, b) => a.courseCode.localeCompare(b.courseCode));
  return { ...empty, programme, open: window.open, lateUntil: window.lateUntil, minCredits: leastOf(rules.minTermCredits, listed, chosen), maxCredits: rules.maxTermCredits, chosenCredits: sum.credits, ...(sum.creditsTenths ? { chosenCreditsTenths: sum.creditsTenths } : {}), ...(againSum ? { againCredits: againSum.credits, ...(againSum.creditsTenths ? { againCreditsTenths: againSum.creditsTenths } : {}) } : {}), ...(attendAgain.length ? { attendAgain } : {}), offerings: rows, exitPoints: readExitPoints(seat.programme.exitPoints).filter(exitCreditsEntered), creditsEarned: earned.credits, ...(earned.creditsTenths ? { creditsEarnedTenths: earned.creditsTenths } : {}), ...(tracks.length ? { tracks } : {}), ...(trackSum ? { trackCreditsTenths: trackSum } : {}), ...(withdrawn.length ? { withdrawn } : {}), ...(listed.settled.length ? { passedAlready: byCourse(listed.settled).map((o) => ({ courseCode: o.course.code, courseName: o.course.name })) } : {}) };
}

/** The tracks a student may take a course for now: those standing, of their programme, whose first semester has come. */
const tracksBegun = (schoolId: string, studentMembershipId: string, seat: Pick<SeatIn, "programmeId" | "semester">, tx: Pick<typeof db, "studentTrack"> = db) =>
  tx.studentTrack.findMany({ where: { schoolId, studentMembershipId, programmeId: seat.programmeId, status: "ACTIVE", fromSemester: { lte: seat.semester } }, orderBy: [{ fromSemester: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { id: true, kind: true, name: true } });

/** The offerings a student of this scheme, semester and division may register on in a term. */
async function availableOfferings(schoolId: string, termId: string, schemeId: string, semester: number, divisionId: string | null) {
  return offeringsBy({ schoolId, termId, course: { schemeId, semester }, OR: [{ divisionId: null }, ...(divisionId ? [{ divisionId }] : [])] });
}

const offeringsBy = (where: Prisma.CourseOfferingWhereInput) =>
  db.courseOffering.findMany({
    where,
    select: { id: true, courseId: true, divisionId: true, facultyMembershipId: true, capacity: true, openToJson: true, course: { select: { schemeId: true, code: true, name: true, kind: true, semester: true, creditsL: true, creditsT: true, creditsP: true, creditsTenths: true, needed: { select: { id: true, code: true, name: true } }, scheme: { select: { programme: { select: { id: true, name: true } } } } } }, slots: { select: { weekday: true, periodId: true, labBatchId: true } }, _count: { select: { registrations: { where: { status: "REGISTERED" } } } } },
    orderBy: [{ course: { kind: "asc" } }, { course: { code: "asc" } }],
  });
type Offered = Awaited<ReturnType<typeof offeringsBy>>[number];
type SeatIn = { programmeId: string; schemeId: string; semester: number; yearOfStudy: number };

/**
 * A student's offerings of a term. `own`: of their scheme and semester, their division's and, where they are on another
 * division's class of it, that one; none of a course passed already, which is in `settled`, but for one they are registered
 * on: `passedEarlier` holds those that an earlier examination had passed. `opened` and `again`: see below.
 */
type Listed = { own: Offered[]; settled: Offered[]; passedEarlier: ReadonlySet<string>; opened: Opened[]; again: Offered[]; passed: Passed };
async function listFor(schoolId: string, termId: string, studentMembershipId: string, seat: SeatIn & { divisionId: string | null }, today: string): Promise<Listed> {
  const [available, registered, passed, standings] = await Promise.all([
    availableOfferings(schoolId, termId, seat.schemeId, seat.semester, seat.divisionId),
    offeringsBy({ schoolId, termId, registrations: { some: { studentMembershipId, status: "REGISTERED" } } }),
    passedCourses(schoolId, studentMembershipId),
    courseStandings(schoolId, [studentMembershipId]),
  ]);
  const again = await offeringsAgain(schoolId, termId, studentMembershipId, available, today);
  const elsewhere = registered.filter((o) => o.course.schemeId === seat.schemeId && o.course.semester === seat.semester && ![...available, ...again].some((x) => x.id === o.id));
  const all = [...available, ...elsewhere];
  const on = new Set(registered.map((o) => o.id));
  const term = new Map(all.map((o) => [o.id, passedIn(standings.get(studentMembershipId), { id: o.courseId, code: o.course.code })]));
  const passedNow = (o: Offered) => term.get(o.id) === termId && standings.get(studentMembershipId)!.has(o.courseId) && on.has(o.id);
  const settled = all.filter((o) => term.get(o.id) !== null && !on.has(o.id));
  const opened = await offeringsOpened(schoolId, termId, seat, [...all, ...again], registered, passed);
  return { own: all.filter((o) => !settled.includes(o)), settled, passedEarlier: new Set(all.filter((o) => term.get(o.id) !== null && on.has(o.id) && !passedNow(o)).map((o) => o.id)), opened, again, passed };
}
const byCourse = (rows: readonly Offered[]) => rows.filter((o, i) => rows.findIndex((x) => x.courseId === o.courseId) === i);

const isRequired = (o: Offered, l: Pick<Listed, "own" | "passedEarlier">) => o.course.kind === "CORE" && !l.passedEarlier.has(o.id) && l.own.some((x) => x.id === o.id);
/** What a registration on it is written as: a course of another programme is an open one, whatever it is there, also when its classes are attended again. */
const storedKind = (o: Offered, seat: Pick<SeatIn, "programmeId">) => (o.course.scheme.programme.id !== seat.programmeId ? "OPEN" : o.course.kind);
/** The least credits asked of a student who has passed some of the semester's courses already: those are earned, and `taken` counts by itself. Whole, in the student's favour. */
const leastOf = (min: number, l: Pick<Listed, "own" | "settled" | "passedEarlier">, taken: ReadonlySet<string>) => {
  const earned = byCourse([...l.settled, ...l.own.filter((o) => l.passedEarlier.has(o.id))].filter((o) => ![...l.settled, ...l.own].some((x) => x.courseId === o.courseId && taken.has(x.id))));
  return Math.max(0, Math.floor(min - earned.reduce((n, o) => n + creditTenthsOf(o.course), 0) / 10));
};
/** The fewer of the two, where either is limited. */
const seatsLeft = (...left: (number | null)[]) => {
  const limits = left.filter((n) => n !== null);
  return limits.length ? Math.max(0, Math.min(...limits)) : null;
};

/** What a student has passed by the results kept here: by the course, and by its code, as the same course stands in each scheme that has it. */
type Passed = { courseIds: ReadonlySet<string>; codes: ReadonlySet<string>; earnedTenths: number };
async function passedCourses(schoolId: string, studentMembershipId: string): Promise<Passed> {
  const { courseIds, earnedTenths } = await passedSoFar(schoolId, studentMembershipId);
  const codes = courseIds.size ? (await db.course.findMany({ where: { schoolId, id: { in: [...courseIds] } }, select: { code: true } })).map((k) => k.code.toUpperCase()) : [];
  return { courseIds, codes: new Set(codes), earnedTenths };
}
const hasPassed = (passed: Passed, course: { id: string; code: string }) => passed.courseIds.has(course.id) || passed.codes.has(course.code.toUpperCase());

/** Whether an offering is open to a student of this programme and year; an empty list of either is all of them. */
const admits = (open: OfferingOpen | null, seat: SeatIn) => open !== null && (!open.programmeIds.length || open.programmeIds.includes(seat.programmeId)) && (!open.years.length || open.years.includes(seat.yearOfStudy));

type Opened = { offering: Offered; /** Of a programme that is not the student's. */ outside: boolean; /** The seats left for students from outside; null: not limited, or the student is not one. */ seatsLeft: number | null };
/**
 * The term's offerings opened to a student beside their own (`listed`): none of a course among those, by its code too, and
 * none they have passed. Whatever else they are registered on (`registered`) stays listed, also after the college has closed
 * it or they have changed programme, so that a save of the rest does not take it from them.
 */
async function offeringsOpened(schoolId: string, termId: string, seat: SeatIn, listed: readonly Offered[], registered: readonly Offered[], passed: Passed): Promise<Opened[]> {
  const open = await offeringsBy({ schoolId, termId, openToJson: { not: null } });
  const kept = registered.filter((o) => !listed.some((x) => x.id === o.id));
  const same = (o: Offered) => (x: Offered) => x.courseId === o.courseId || x.course.code.toUpperCase() === o.course.code.toUpperCase();
  const more = open.filter((o) => admits(readOpenTo(o.openToJson), seat) && !kept.some((x) => x.id === o.id) && !listed.some(same(o)) && !hasPassed(passed, { id: o.courseId, code: o.course.code }));
  const rows = [...kept, ...more].sort((a, b) => a.course.code.localeCompare(b.course.code) || (a.id < b.id ? -1 : 1));
  const limited = rows.filter((o) => o.course.scheme.programme.id !== seat.programmeId && readOpenTo(o.openToJson)?.seats != null);
  const taken = await fromOutside(db, limited.map((o) => ({ id: o.id, programmeId: o.course.scheme.programme.id })));
  return rows.map((offering) => ({ offering, outside: offering.course.scheme.programme.id !== seat.programmeId, seatsLeft: limited.includes(offering) ? readOpenTo(offering.openToJson)!.seats! - (taken.get(offering.id) ?? 0) : null }));
}

/**
 * The term's classes of the subjects a student must attend again, whatever their division and semester; a subject the
 * student's own semester is taught (`own`) is among those already. One they are registered on stays listed when the
 * shortage has been condoned since, so that they may still leave it.
 */
async function offeringsAgain(schoolId: string, termId: string, studentMembershipId: string, own: Awaited<ReturnType<typeof availableOfferings>>, today: string) {
  const [open, registered] = await Promise.all([
    db.backlog.findMany({ where: { schoolId, studentMembershipId, status: "OPEN" }, select: { studentMembershipId: true, courseId: true, firstFailedAt: true } }),
    db.courseRegistration.findMany({ where: { schoolId, studentMembershipId, termId, status: "REGISTERED" }, select: { offering: { select: { courseId: true } } } }),
  ]);
  const papers = [...open, ...registered.map((r) => ({ studentMembershipId, courseId: r.offering.courseId }))].filter((p) => !own.some((o) => o.courseId === p.courseId));
  const bars = await barsStanding(schoolId, papers, { beforeTerm: termId });
  if (bars.size === 0) return [];
  const [limits, zone] = await Promise.all([paperLimits(schoolId, [studentMembershipId]), collegeZone(schoolId)]);
  const limit = limits.get(studentMembershipId);
  const owed = open.filter((b) => bars.get(sittingKey(b))?.lifted === false && !backlogLapsed(collegeDayOf(b.firstFailedAt, zone), today, limit)).map((b) => b.courseId);
  const kept = registered.map((r) => r.offering.courseId).filter((courseId) => bars.has(sittingKey({ studentMembershipId, courseId })));
  const courseIds = [...new Set([...owed, ...kept])];
  return courseIds.length ? offeringsBy({ schoolId, termId, courseId: { in: courseIds } }) : [];
}

/** Whether the college has the list at all: it bars by the subject, or did and somebody was. */
export async function attendAgainShown(schoolId: string): Promise<boolean> {
  if (!(await isModuleOn(schoolId, "ACADEMICS"))) return false;
  if ((await academicsSettings(schoolId)).shortageBars === "SUBJECT") return true;
  return (await db.membership.findFirst({ where: { schoolId, ...EVER_SHORT }, select: { id: true } })) !== null;
}

/** How many of the subjects to be attended again a page of the college's list shows. */
export const ATTEND_AGAIN_PAGE = 50;
/** The college's list of what its students must attend again, for the office, the principal and the exam cell. */
export async function attendAgainList(ctx: ActiveContext, query: { page?: number } = {}): Promise<AttendAgainList> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL", "EXAM_CONTROLLER"]);
  const today = todayKey(c.timeZone);
  const term = await currentTerm(c.schoolId, today);
  const all = await attendAgainOf(c.schoolId, today, term);
  const page = Math.min(query.page ?? 1, Math.max(1, Math.ceil(all.length / ATTEND_AGAIN_PAGE)));
  return { termName: term?.name ?? null, items: all.slice((page - 1) * ATTEND_AGAIN_PAGE, page * ATTEND_AGAIN_PAGE), total: all.length, page, pageSize: ATTEND_AGAIN_PAGE };
}

/** A student's registration for a term: their own, or (the office) anyone's. */
export async function registrationView(ctx: ActiveContext, query: { termId?: string; studentMembershipId?: string }): Promise<RegistrationView> {
  const c = await academicsCaller(ctx, ["STUDENT", "ADMIN"]);
  return viewFor(c, await subjectOf(c, query.studentMembershipId), query.termId);
}

/** For the student's home: the same view, without asking again who is calling. */
export async function registrationViewFor(c: Caller, termId?: string): Promise<RegistrationView> {
  return viewFor(c, await subjectOf(c), termId);
}

export async function saveRegistration(ctx: ActiveContext, input: { termId: string; offeringIds: string[]; studentMembershipId?: string; neededPassed?: boolean; forTracks?: { offeringId: string; trackId: string }[] }): Promise<RegistrationView> {
  const c = await academicsCaller(ctx, ["STUDENT", "ADMIN"]);
  const subject = await subjectOf(c, input.studentMembershipId);
  const today = todayKey(c.timeZone);
  const term = await db.academicTerm.findFirst({ where: { id: input.termId, schoolId: c.schoolId } });
  if (!term) throw new RuleRefusal("academics.refuseUnknownTerm", 422, undefined, "termId");
  const seat = await db.studentProgramme.findUnique({ where: { studentMembershipId: subject.membershipId }, select: { programmeId: true, schemeId: true, semester: true, yearOfStudy: true, divisionId: true, status: true, scheme: { select: { passingRules: true } } } });
  if (!seat || seat.status !== "ACTIVE") throw new RuleRefusal("academics.refuseNoSeat", 422);
  const window = await windowOf(c.schoolId, subject.membershipId, term, today);
  if (!window.open) throw new RuleRefusal("academics.refuseWindowClosed", 409, { from: term.registrationOpensOn, to: term.registrationClosesOn });

  const listed = await listFor(c.schoolId, term.id, subject.membershipId, seat, today);
  const { own, opened, again, passed } = listed;
  const isAgain = new Set(again.map((o) => o.id));
  const openBy = new Map(opened.map((o) => [o.offering.id, o]));
  const available = [...own, ...opened.map((o) => o.offering), ...again];
  const byId = new Map(available.map((o) => [o.id, o]));
  // A page or a phone that was open when the course was passed still sends it: it is left out, as the page now does.
  const settled = new Set(listed.settled.map((o) => o.id));
  const sent = input.offeringIds.filter((id) => !settled.has(id));
  const unknown = sent.find((id) => !byId.has(id));
  if (unknown) throw new RuleRefusal("academics.refuseNotYourOffering", 422, undefined, "offeringIds", unknown);
  // Every core course of the semester is on the list, asked for or not; a core course offered to the
  // student's division wins over the same course shared across divisions. A class attended again is the student's to choose.
  // The class they are on already stands before another of the same course.
  const before = await db.courseRegistration.findMany({ where: { studentMembershipId: subject.membershipId, termId: term.id }, select: { offeringId: true, status: true, trackId: true } });
  const had = new Map(before.filter((b) => b.status === "REGISTERED").map((b) => [b.offeringId, b]));
  const chosen = new Set(sent);
  for (const o of [...own.filter((x) => had.has(x.id)), ...own.filter((x) => !had.has(x.id))]) if (isRequired(o, listed) && ![...chosen].some((id) => byId.get(id)!.courseId === o.courseId)) chosen.add(o.id);
  const set = [...chosen].map((id) => byId.get(id)!);
  // By the course and not its code: a subject attended again may bear the code of another in the student's present scheme.
  const twice = set.find((o, i) => set.findIndex((x) => x.courseId === o.courseId) < i);
  if (twice) throw new RuleRefusal("academics.refuseSameCourseTwice", 422, undefined, "offeringIds", twice.id);
  // As it stands, a course taken anew after a failure with the track it was first taken for, unless it is said here. What is
  // said is of the tracks standing now: a course of one left or finished since stays there, the office's to change.
  const [earlier, begun, minors] = await Promise.all([trackCoursesOf(c.schoolId, [subject.membershipId]).then((m) => m.get(subject.membershipId)!.of), tracksBegun(c.schoolId, subject.membershipId, seat).then((rows) => new Set(rows.map((x) => x.id))), minorsOf(c.schoolId, subject.membershipId)]);
  const said = input.forTracks && new Map(input.forTracks.map((x) => [x.offeringId, x.trackId]));
  const trackOf = new Map<string, string>();
  for (const o of set) {
    const required = isRequired(o, listed);
    const core = storedKind(o, seat) === "CORE";
    const held = had.has(o.id) ? had.get(o.id)!.trackId : required ? null : earlier.get(o.courseId);
    const stands = core && held && minors.has(held) ? null : held;
    const asked = said?.get(o.id);
    if (asked && (required || (core && minors.has(asked)))) throw new RuleRefusal("academics.refuseTrackCore", 422, { course: o.course.code }, "forTracks", o.id);
    if (asked && !begun.has(asked)) throw new RuleRefusal("academics.refuseTrackNotYours", 422, undefined, "forTracks", o.id);
    const track = asked ?? (said && !required && stands && begun.has(stands) ? null : stands);
    if (track) trackOf.set(o.id, track);
  }
  const rules = readPassingRules(seat.scheme.passingRules);
  const credits = registrationTenths(set.map((o) => ({ id: o.id, courseCode: o.course.code, credits: 0, creditsTenths: creditTenthsOf(o.course), chosen: true, required: false, again: isAgain.has(o.id) })), true, (o) => minors.has(trackOf.get(o.id) ?? "")).term / 10;
  if (credits > rules.maxTermCredits) throw new RuleRefusal("academics.refuseOverCredits", 422, { credits, max: rules.maxTermCredits }, "offeringIds");
  // Not asked of a term in which nothing of the student's semester is taught: the class attended again may be all they are here for.
  const least = leastOf(rules.minTermCredits, listed, chosen);
  if (credits < least && (own.length > 0 || again.length === 0)) throw new RuleRefusal("academics.refuseUnderCredits", 422, { credits, min: least }, "offeringIds");
  // A lab hour of one batch is that batch's students' hour alone (TA-061): batch A and batch B of a division may sit
  // two courses' labs at one hour, as the timetable allows, and only the student's own batch's hour can clash.
  const batchSlots = set.some((o) => o.slots.some((s) => s.labBatchId));
  const myBatches = batchSlots ? new Set((await db.labBatchMember.findMany({ where: { studentMembershipId: subject.membershipId, untilKey: null }, select: { batchId: true } })).map((b) => b.batchId)) : new Set<string>();
  const seen = new Map<string, (typeof set)[number]>();
  for (const o of set) {
    for (const s of o.slots.filter((x) => !x.labBatchId || myBatches.has(x.labBatchId))) {
      const k = slotKey(s);
      const other = seen.get(k);
      // At the one of the two that can be unticked.
      if (other && other.courseId !== o.courseId) throw new RuleRefusal("academics.refuseClash", 409, { a: other.course.code, b: o.course.code }, "offeringIds", (isRequired(o, listed) ? other : o).id);
      seen.set(k, o);
    }
  }
  const adding = set.filter((o) => !had.has(o.id));
  const dropping = [...had.keys()].filter((id) => !chosen.has(id));
  const moving = set.filter((o) => had.has(o.id) && (had.get(o.id)!.trackId ?? null) !== (trackOf.get(o.id) ?? null));
  // Asked of what the student now chooses, and not of a course they already sit in: a result may have been corrected since.
  const unmet = adding.filter((o) => o.course.needed && !isRequired(o, listed) && !isAgain.has(o.id) && !hasPassed(passed, o.course.needed));
  if (unmet.length && !(input.neededPassed && c.role === "ADMIN")) throw new RuleRefusal(c.role === "ADMIN" ? "academics.refuseNeededOffice" : "academics.refuseNeeded", 409, { course: unmet[0]!.course.code, needed: `${unmet[0]!.course.needed!.code} ${unmet[0]!.course.needed!.name}` }, "offeringIds", unmet[0]!.id);
  const late = !(today >= term.registrationOpensOn && today <= term.registrationClosesOn);
  if (adding.length || dropping.length || moving.length) {
    await db.$tenantTransaction(async (raw) => {
      const tx = raw as typeof db;
      // A track is left or finished under its own row (academics-tracks.ts): asked again here, so that none takes a course after it.
      const named = [...new Set([...adding, ...moving].flatMap((o) => said?.get(o.id) ?? []))].sort();
      for (const id of named) {
        await tx.$queryRaw`SELECT 1 FROM "StudentTrack" WHERE "id" = ${id} FOR UPDATE`;
        const now = await tx.studentTrack.findUnique({ where: { id }, select: { status: true } });
        if (now?.status !== "ACTIVE") throw new RuleRefusal("academics.refuseTrackNotYours", 422, undefined, "forTracks", [...adding, ...moving].find((o) => said?.get(o.id) === id)?.id);
      }
      for (const o of moving) await tx.courseRegistration.updateMany({ where: { offeringId: o.id, studentMembershipId: subject.membershipId, status: "REGISTERED" }, data: { trackId: trackOf.get(o.id) ?? null } });
      // In one order whoever registers, as carryRegistrations locks them.
      for (const o of [...adding].sort((a, b) => (a.id < b.id ? -1 : 1))) {
        // Seats are counted under the offering's own row lock, so two students taking the last seat are one taken and one refused.
        await tx.$queryRaw`SELECT 1 FROM "CourseOffering" WHERE "id" = ${o.id} FOR UPDATE`;
        if (o.capacity !== null && (await tx.courseRegistration.count({ where: { offeringId: o.id, status: "REGISTERED" } })) >= o.capacity) throw new RuleRefusal("academics.refuseFull", 409, { course: o.course.code }, "offeringIds", o.id);
        const outside = openBy.get(o.id)?.outside ?? false;
        if (openBy.has(o.id)) {
          // Read again under the lock: the college may have closed the course to others, or the last of their seats may be gone.
          const open = readOpenTo((await tx.courseOffering.findUniqueOrThrow({ where: { id: o.id }, select: { openToJson: true } })).openToJson);
          if (!open || !admits(open, seat)) throw new RuleRefusal("academics.refuseNotYourOffering", 422, undefined, "offeringIds", o.id);
          if (outside && open.seats !== null && ((await fromOutside(tx, [{ id: o.id, programmeId: o.course.scheme.programme.id }])).get(o.id) ?? 0) >= open.seats) throw new RuleRefusal("academics.refuseFullOutside", 409, { course: o.course.code }, "offeringIds", o.id);
        }
        const kind = storedKind(o, seat);
        await tx.courseRegistration.upsert({
          where: { offeringId_studentMembershipId: { offeringId: o.id, studentMembershipId: subject.membershipId } },
          create: { schoolId: c.schoolId, studentMembershipId: subject.membershipId, offeringId: o.id, termId: term.id, kind, byUserId: c.userId, late, trackId: trackOf.get(o.id) ?? null },
          update: { status: "REGISTERED", kind, registeredAt: new Date(), withdrawnAt: null, byUserId: c.userId, late, trackId: trackOf.get(o.id) ?? null },
        });
      }
      if (dropping.length) await tx.courseRegistration.updateMany({ where: { studentMembershipId: subject.membershipId, termId: term.id, offeringId: { in: dropping } }, data: { status: "DROPPED" } });
      await carryMarks(tx, c.schoolId, subject.membershipId, adding.map((o) => o.id));
    });
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.registration", targetType: "Membership", targetId: subject.membershipId, meta: { termId: term.id, added: adding.map((o) => o.course.code), dropped: dropping.length, credits, ...(set.some((o) => isAgain.has(o.id)) ? { again: set.filter((o) => isAgain.has(o.id)).map((o) => o.course.code) } : {}), ...(unmet.length ? { neededPassedSaid: unmet.map((o) => o.course.needed!.code) } : {}), ...(trackOf.size ? { forTracks: set.filter((o) => trackOf.has(o.id)).map((o) => o.course.code) } : {}), late, onBehalf: c.role !== "STUDENT" } });
  }
  return viewFor(c, subject, term.id);
}

/* ------------------------------------------ given up after registration */

type TermDays = { registrationOpensOn: string; registrationClosesOn: string; withdrawBy: string | null };
/** After registration has closed and up to the term's last day for it; until then a course is unticked and the rest saved. */
const mayGiveUp = (term: TermDays, today: string) => term.withdrawBy !== null && today > term.registrationClosesOn && today <= term.withdrawBy;

/**
 * A course given up in the term (ACAD-08): the student's to do, or the office's for them. The row stays, marked with the day,
 * so its marked lectures keep their owner. A core course cannot be given up unless an earlier examination passed it, nor one
 * whose college marks are locked or that an examination form holds, and what is left stays within the least credits the scheme asks for the term, as a registration does.
 */
export async function withdrawCourse(ctx: ActiveContext, input: { offeringId: string; studentMembershipId?: string }): Promise<RegistrationView> {
  const c = await academicsCaller(ctx, ["STUDENT", "ADMIN"]);
  const subject = await subjectOf(c, input.studentMembershipId);
  const today = todayKey(c.timeZone);
  const where = { offeringId_studentMembershipId: { offeringId: input.offeringId, studentMembershipId: subject.membershipId } };
  const reg = await db.courseRegistration.findUnique({ where, select: { id: true, schoolId: true, status: true, withdrawnAt: true, trackId: true, term: true, offering: { select: { courseId: true, facultyMembershipId: true, course: { select: { code: true, name: true } } } } } });
  if (!reg || reg.schoolId !== c.schoolId || (reg.status !== "REGISTERED" && !reg.withdrawnAt)) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const { term, offering } = reg;
  // Pressed twice, or given up from the office at the same moment: it is as it was asked.
  if (reg.status !== "REGISTERED") return viewFor(c, subject, term.id);
  if (!term.withdrawBy) throw new RuleRefusal("academics.refuseNoWithdrawal", 409, { term: term.name });
  if (today <= term.registrationClosesOn) throw new RuleRefusal("academics.refuseWithdrawEarly", 409, { until: isoToDisplayDate(term.registrationClosesOn) });
  if (today > term.withdrawBy) throw new RuleRefusal("academics.refuseWithdrawLate", 409, { until: isoToDisplayDate(term.withdrawBy) });
  const seat = await db.studentProgramme.findUnique({ where: { studentMembershipId: subject.membershipId }, select: { programmeId: true, yearOfStudy: true, schemeId: true, semester: true, divisionId: true, scheme: { select: { passingRules: true } } } });
  if (!seat) throw new RuleRefusal("academics.refuseNoSeat", 422);
  const listed = await listFor(c.schoolId, term.id, subject.membershipId, seat, today);
  if (listed.own.some((o) => o.id === input.offeringId && isRequired(o, listed))) throw new RuleRefusal("academics.refuseWithdrawCore", 409, { course: offering.course.code });
  const again = new Set(listed.again.map((o) => o.id));
  const asked = readPassingRules(seat.scheme.passingRules).minTermCredits;
  const minors = await minorsOf(c.schoolId, subject.membershipId);
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    // One student's courses are given up one after the other, so that two at once cannot together go under the least credits.
    await tx.$queryRaw`SELECT 1 FROM "StudentProgramme" WHERE "studentMembershipId" = ${subject.membershipId} FOR UPDATE`;
    // The marks are locked under this row, by the head: whichever comes first is seen by the other.
    await tx.$queryRaw`SELECT 1 FROM "CourseOffering" WHERE "id" = ${input.offeringId} FOR UPDATE`;
    if (await tx.internalLock.findUnique({ where: { offeringId: input.offeringId }, select: { id: true } })) throw new RuleRefusal("academics.refuseWithdrawLocked", 409, { course: offering.course.code });
    const forms = await tx.examForm.findMany({ where: { schoolId: c.schoolId, studentMembershipId: subject.membershipId, session: { termId: term.id } }, select: { coursesJson: true } });
    if (forms.some((f) => formCourses(f.coursesJson).some((k) => k.courseId === offering.courseId))) throw new RuleRefusal("academics.refuseWithdrawForm", 409, { course: offering.course.code });
    const left = await tx.courseRegistration.findMany({ where: { studentMembershipId: subject.membershipId, termId: term.id, status: "REGISTERED", offeringId: { not: input.offeringId } }, select: { offeringId: true, trackId: true, offering: { select: { course: { select: { creditsL: true, creditsT: true, creditsP: true, creditsTenths: true } } } } } });
    const credits = left.filter((r) => !again.has(r.offeringId) && !minors.has(r.trackId ?? "")).reduce((n, r) => n + creditTenthsOf(r.offering.course), 0) / 10;
    const min = leastOf(asked, listed, new Set(left.map((r) => r.offeringId)));
    // A class attended again is outside the term's credits, so leaving it takes nothing from them; nor does a course taken for a minor or honours.
    if (!again.has(input.offeringId) && !minors.has(reg.trackId ?? "") && credits < min) throw new RuleRefusal("academics.refuseWithdrawUnder", 409, { course: offering.course.code, credits, min });
    return (await tx.courseRegistration.updateMany({ where: { id: reg.id, status: "REGISTERED" }, data: { status: "DROPPED", withdrawnAt: new Date() } })).count;
  });
  if (done) {
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.registration.withdraw", targetType: "Membership", targetId: subject.membershipId, meta: { termId: term.id, course: offering.course.code, onBehalf: c.role !== "STUDENT" } });
    const course = `${offering.course.code} ${offering.course.name}`;
    const people = await db.membership.findMany({ where: { id: { in: [offering.facultyMembershipId ?? "", ...(c.role === "STUDENT" ? [] : [subject.membershipId])] }, status: "ACTIVE", leftAt: null }, select: { id: true, userId: true } });
    for (const p of people) {
      const teacher = p.id !== subject.membershipId;
      await notify({ userId: p.userId, schoolId: c.schoolId, kind: "SYSTEM", titleKey: teacher ? "academics.notifyWithdrewTitle" : "academics.notifyWithdrawnTitle", titleVars: { course }, bodyKey: teacher ? "academics.notifyWithdrewBody" : "academics.notifyWithdrawnBody", bodyVars: teacher ? { name: subject.name } : { term: term.name }, url: teacher ? "/faculty" : "/student/registration" });
    }
  }
  return viewFor(c, subject, term.id);
}

/* ----------------------------------------------------- not registered yet */

/** How many students a page of the list shows. */
export const NOT_REGISTERED_PAGE = 50;
/**
 * The students registered on nothing in a term though courses of their semester are offered to them. Whose semester has none
 * is counted apart: nothing is asked of them, and the office may have forgotten to open their courses.
 */
export async function notRegistered(ctx: ActiveContext, query: { termId?: string; programmeId?: string; page?: number } = {}): Promise<NotRegistered> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL"]);
  const today = todayKey(c.timeZone);
  const term = query.termId ? await db.academicTerm.findFirst({ where: { id: query.termId, schoolId: c.schoolId } }) : await currentTerm(c.schoolId, today);
  if (query.termId && !term) throw new RuleRefusal("academics.refuseUnknownTerm", 422, undefined, "termId");
  const begun = term !== null && today >= term.registrationOpensOn;
  const none = { term: term ? termView(term, today) : null, begun, items: [], total: 0, notOffered: 0, page: 1, pageSize: NOT_REGISTERED_PAGE };
  if (!term || !begun) return none;
  const [offered, seats] = await Promise.all([
    db.courseOffering.findMany({ where: { schoolId: c.schoolId, termId: term.id }, select: { divisionId: true, courseId: true, course: { select: { code: true, schemeId: true, semester: true } } } }),
    db.studentProgramme.findMany({
      where: { schoolId: c.schoolId, ...SEATED_NOW, ...(query.programmeId ? { programmeId: query.programmeId } : {}), student: { ...SEATED_NOW.student, status: "ACTIVE", courseRegistrations: { none: { termId: term.id, status: "REGISTERED" } } } },
      select: { studentMembershipId: true, schemeId: true, semester: true, divisionId: true, programme: { select: { code: true } }, student: { select: { studentCode: true, user: { select: { name: true, preferredName: true } } } } },
    }),
  ]);
  const taught = new Map<string, { id: string; code: string }[]>();
  for (const o of offered) {
    const k = `${o.course.schemeId}|${o.course.semester}|${o.divisionId ?? ""}`;
    taught.set(k, [...(taught.get(k) ?? []), { id: o.courseId, code: o.course.code }]);
  }
  const coursesFor = (s: (typeof seats)[number]) => [...new Set(["", s.divisionId ?? ""])].flatMap((d) => taught.get(`${s.schemeId}|${s.semester}|${d}`) ?? []);
  const semesterTaught = seats.filter((s) => coursesFor(s).length > 0);
  // Nothing is asked of a student who has passed every one of them already.
  const standings = await courseStandings(c.schoolId, semesterTaught.map((s) => s.studentMembershipId));
  const waiting = semesterTaught.filter((s) => coursesFor(s).some((k) => passedIn(standings.get(s.studentMembershipId), k) === null));
  const divisions = await divisionNames(waiting.map((s) => s.divisionId));
  const all = waiting
    .map((s) => ({ studentMembershipId: s.studentMembershipId, name: nameOf(s.student.user), studentCode: s.student.studentCode, programmeCode: s.programme.code, semester: s.semester, divisionName: s.divisionId ? (divisions.get(s.divisionId) ?? null) : null }))
    .sort((a, b) => a.programmeCode.localeCompare(b.programmeCode) || a.semester - b.semester || (a.divisionName ?? "").localeCompare(b.divisionName ?? "") || a.name.localeCompare(b.name) || (a.studentMembershipId < b.studentMembershipId ? -1 : 1));
  const page = Math.min(query.page ?? 1, Math.max(1, Math.ceil(all.length / NOT_REGISTERED_PAGE)));
  return { ...none, items: all.slice((page - 1) * NOT_REGISTERED_PAGE, page * NOT_REGISTERED_PAGE), total: all.length, notOffered: seats.length - semesterTaught.length, page };
}

/* ------------------------------------------------- a change of division */

/** Whether a registration is of a course the student has from outside their own scheme and semester, by its opening. */
const openedTo = (seat: SeatIn, r: { kind: string; offering: { openToJson: string | null; course: { schemeId: string; semester: number; scheme: { programmeId: string } } } }) =>
  (r.kind === "OPEN" && r.offering.course.scheme.programmeId !== seat.programmeId) || (admits(readOpenTo(r.offering.openToJson), seat) && (r.offering.course.schemeId !== seat.schemeId || r.offering.course.semester !== seat.semester));

export type CarriedRegistrations = Required<NonNullable<SeatSaved["registrations"]>>;

/**
 * The student's courses taken along to their division, inside the seat's own transaction (saveSeat): each
 * registration of an unfinished term that stands on another division's class moves to the same course's class of
 * this one (or the one shared across divisions), with the test marks. What registration would refuse stays where it
 * is and is told: a course the division is not offered, a full class, an hour the student already has. So does a
 * class whose internal marks are locked while the old class's are not: the total could then be frozen in neither.
 * The old division's lab batch ends the day before, or on the day of its last register with the student's mark; a
 * batch whose practical stays behind is kept until that course moves too, or its register would lose the student. A
 * class attended again was never of the student's division: it stays, with its batch, and nobody is told of it. So
 * does a course opened to the student from another programme or year.
 */
export async function carryRegistrations(tx: typeof db, c: Pick<Caller, "schoolId" | "userId" | "timeZone">, studentMembershipId: string, divisionId: string | null): Promise<CarriedRegistrations> {
  const today = todayKey(c.timeZone);
  const out: CarriedRegistrations = { carried: [], left: [], marksLeft: [] };
  const select = { id: true, courseId: true, termId: true, divisionId: true, capacity: true, openToJson: true, course: { select: { code: true, name: true, kind: true, schemeId: true, semester: true, scheme: { select: { programmeId: true } } } }, slots: { select: { weekday: true, periodId: true, labBatchId: true } }, lock: { select: { id: true } } } as const;
  const regs = await tx.courseRegistration.findMany({ where: { schoolId: c.schoolId, studentMembershipId, status: "REGISTERED", term: { endsOn: { gte: today } } }, select: { id: true, kind: true, late: true, creditHead: true, trackId: true, offering: { select } } });
  const others = regs.filter((r) => r.offering.divisionId !== null && r.offering.divisionId !== divisionId);
  const again = new Set((await attendedAgain(c.schoolId, others.map((r) => ({ id: r.id, studentMembershipId, courseId: r.offering.courseId, termId: r.offering.termId, course: r.offering.course })), tx)).map((r) => r.id));
  const seat = others.length ? await tx.studentProgramme.findUnique({ where: { studentMembershipId }, select: { programmeId: true, schemeId: true, semester: true, yearOfStudy: true } }) : null;
  for (const r of others) if (seat && openedTo(seat, r)) again.add(r.id);
  const elsewhere = others.filter((r) => !again.has(r.id)).sort((a, b) => Number(b.kind === "CORE") - Number(a.kind === "CORE") || a.offering.course.code.localeCompare(b.offering.course.code));
  const targets = divisionId && elsewhere.length ? await tx.courseOffering.findMany({ where: { schoolId: c.schoolId, termId: { in: elsewhere.map((r) => r.offering.termId) }, courseId: { in: elsewhere.map((r) => r.offering.courseId) }, OR: [{ divisionId }, { divisionId: null }] }, select }) : [];
  const targetOf = new Map(elsewhere.map((r) => {
    const same = targets.filter((x) => x.termId === r.offering.termId && x.courseId === r.offering.courseId);
    return [r.id, same.find((x) => x.divisionId === divisionId) ?? same[0] ?? null] as const;
  }));
  const ids = [...new Set([...targetOf.values()].filter((x) => x !== null).map((x) => x.id))].sort();
  // Held as registration holds them, so the last seat is given once.
  if (ids.length) await tx.$queryRaw`SELECT 1 FROM "CourseOffering" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;
  const againBatches = new Set(regs.filter((r) => again.has(r.id)).flatMap((r) => r.offering.slots.flatMap((s) => s.labBatchId ?? [])));
  const batches = ids.length ? new Set((await tx.labBatchMember.findMany({ where: { studentMembershipId, untilKey: null, ...(divisionId ? { OR: [{ divisionId }, { batchId: { in: [...againBatches] } }] } : {}) }, select: { batchId: true } })).map((b) => b.batchId)) : new Set<string>();
  const hours = (o: { termId: string; slots: { weekday: number; periodId: string; labBatchId: string | null }[] }) => o.slots.filter((s) => !s.labBatchId || batches.has(s.labBatchId)).map((s) => `${o.termId}|${slotKey(s)}`);
  // The hours of the courses that stay the student's own: those of the division they left are no longer kept.
  const taken = new Set(regs.filter((r) => !elsewhere.includes(r)).flatMap((r) => hours(r.offering)));
  for (const r of elsewhere) {
    const target = targetOf.get(r.id) ?? null;
    const course = { courseCode: r.offering.course.code, courseName: r.offering.course.name };
    const stays = (reason: "NOT_OFFERED" | "FULL" | "CLASH" | "LOCKED") => out.left.push({ offeringId: r.offering.id, ...course, reason });
    if (!target) stays("NOT_OFFERED");
    else if (await tx.internalLock.findUnique({ where: { offeringId: target.id }, select: { id: true } }) && !r.offering.lock) stays("LOCKED");
    else if (target.capacity !== null && (await tx.courseRegistration.count({ where: { offeringId: target.id, status: "REGISTERED", NOT: { studentMembershipId } } })) >= target.capacity) stays("FULL");
    else if (hours(target).some((h) => taken.has(h))) stays("CLASH");
    else {
      await tx.courseRegistration.upsert({
        where: { offeringId_studentMembershipId: { offeringId: target.id, studentMembershipId } },
        create: { schoolId: c.schoolId, studentMembershipId, offeringId: target.id, termId: target.termId, kind: r.kind, byUserId: c.userId, late: r.late, creditHead: r.creditHead, trackId: r.trackId },
        update: { status: "REGISTERED", registeredAt: new Date(), withdrawnAt: null, byUserId: c.userId, late: r.late, creditHead: r.creditHead, trackId: r.trackId },
      });
      await tx.courseRegistration.update({ where: { id: r.id }, data: { status: "DROPPED" } });
      for (const h of hours(target)) taken.add(h);
      out.carried.push({ offeringId: target.id, ...course });
    }
  }
  const stayed = new Set(out.left.map((x) => x.offeringId));
  await leaveOtherBatches(tx, studentMembershipId, divisionId, today, new Set([...againBatches, ...elsewhere.filter((r) => stayed.has(r.offering.id)).flatMap((r) => r.offering.slots.map((s) => s.labBatchId))]));
  // Also for a student who changed class before today: the marks still standing with the old class alone.
  const now = await tx.courseRegistration.findMany({ where: { schoolId: c.schoolId, studentMembershipId, status: "REGISTERED", term: { endsOn: { gte: today } } }, select: { offeringId: true } });
  out.marksLeft = await carryMarks(tx, c.schoolId, studentMembershipId, now.map((r) => r.offeringId));
  return out;
}

/** The student's open batch rows of any other division closed, but for the batches `kept`. */
async function leaveOtherBatches(tx: typeof db, studentMembershipId: string, divisionId: string | null, today: string, kept: ReadonlySet<string | null>): Promise<void> {
  const open = await tx.labBatchMember.findMany({ where: { studentMembershipId, untilKey: null, ...(divisionId ? { NOT: { divisionId } } : {}) }, select: { id: true, batchId: true, fromKey: true } });
  for (const row of open.filter((x) => !kept.has(x.batchId))) {
    const last = await tx.lectureAttendance.findFirst({ where: { studentMembershipId, lecture: { labBatchId: row.batchId, dateKey: { gte: today } } }, orderBy: { lecture: { dateKey: "desc" } }, select: { lecture: { select: { dateKey: true } } } });
    const until = last?.lecture.dateKey ?? addDaysToKey(today, -1);
    if (row.fromKey > until) await tx.labBatchMember.delete({ where: { id: row.id } });
    else await tx.labBatchMember.update({ where: { id: row.id }, data: { untilKey: until } });
  }
}

/* ---------------------------------------------------- late registrations */

export async function listLateRegistrations(ctx: ActiveContext): Promise<z.infer<typeof lateRegistrationsSchema>> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL"]);
  const select = { id: true, studentMembershipId: true, termId: true, reason: true, openUntil: true, status: true, askedAt: true, decidedAt: true, term: { select: { name: true } }, student: { select: { user: { select: { name: true, preferredName: true } } } } } as const;
  // Every one that waits is read, longest waiting first, whatever the number decided: the principal's front page counts them from this list.
  const [waiting, decided] = await Promise.all([
    db.lateRegistration.findMany({ where: { schoolId: c.schoolId, status: "ASKED" }, orderBy: [{ askedAt: "asc" }, { id: "asc" }], select }),
    db.lateRegistration.findMany({ where: { schoolId: c.schoolId, status: { not: "ASKED" } }, orderBy: [{ term: { startsOn: "desc" } }, { decidedAt: "desc" }, { id: "asc" }], take: 200, select }),
  ]);
  const rows = [...waiting, ...decided];
  return {
    items: rows.map((r) => ({ id: r.id, studentMembershipId: r.studentMembershipId, studentName: nameOf(r.student.user), termId: r.termId, termName: r.term.name, reason: r.reason, openUntil: r.openUntil, status: r.status as "ASKED", askedAt: r.askedAt.toISOString(), decidedAt: r.decidedAt?.toISOString() ?? null })),
    canDecide: c.role === "PRINCIPAL",
  };
}

/** The office asks for a student's registration to open after the window; the principal decides. */
export async function askLateRegistration(ctx: ActiveContext, input: { studentMembershipId: string; termId: string; reason: string; openUntil: string }): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const [student, term] = await Promise.all([
    db.membership.findFirst({ where: { id: input.studentMembershipId, schoolId: c.schoolId, role: "STUDENT", status: "ACTIVE" }, select: { id: true } }),
    db.academicTerm.findFirst({ where: { id: input.termId, schoolId: c.schoolId }, select: { id: true, name: true, endsOn: true } }),
  ]);
  if (!student) throw new RuleRefusal("academics.refuseNotStudent", 422, undefined, "studentMembershipId");
  if (!term) throw new RuleRefusal("academics.refuseUnknownTerm", 422, undefined, "termId");
  const today = todayKey(c.timeZone);
  if (input.openUntil < today || input.openUntil > term.endsOn) throw new RuleRefusal("academics.refuseLateUntil", 422, undefined, "openUntil");
  const open = await db.lateRegistration.findFirst({ where: { schoolId: c.schoolId, studentMembershipId: student.id, termId: term.id, status: "ASKED" }, select: { id: true } });
  if (open) return open;
  const row = await db.lateRegistration.create({ data: { schoolId: c.schoolId, studentMembershipId: student.id, termId: term.id, reason: input.reason, openUntil: input.openUntil, askedByUserId: c.userId }, select: { id: true } });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.late.ask", targetType: "LateRegistration", targetId: row.id, meta: { termId: term.id, openUntil: input.openUntil } });
  const principals = await db.membership.findMany({ where: { schoolId: c.schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null }, select: { userId: true } });
  for (const p of principals) await notify({ userId: p.userId, schoolId: c.schoolId, kind: "SYSTEM", titleKey: "academics.notifyLateAskTitle", bodyKey: "academics.notifyLateAskBody", bodyVars: { term: term.name }, url: "/admin/academics/registration" });
  return row;
}

export async function decideLateRegistration(ctx: ActiveContext, id: string, approve: boolean): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["PRINCIPAL"]);
  const row = await db.lateRegistration.findFirst({ where: { id, schoolId: c.schoolId }, select: { id: true, status: true, studentMembershipId: true, openUntil: true, term: { select: { name: true } }, student: { select: { userId: true } } } });
  if (!row) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const status = approve ? "APPROVED" : "REFUSED";
  if (row.status === status) return { changed: false };
  if (row.status !== "ASKED") throw new RuleRefusal("academics.refuseDecided", 409);
  const moved = await db.lateRegistration.updateMany({ where: { id, status: "ASKED" }, data: { status, decidedByUserId: c.userId, decidedAt: new Date() } });
  if (!moved.count) {
    // Another decision landed between the read and the write (TA-541): the same one is the no-op it says; the other is refused.
    const now = await db.lateRegistration.findFirst({ where: { id, schoolId: c.schoolId }, select: { status: true } });
    if (now?.status === status) return { changed: false };
    throw new RuleRefusal("academics.refuseDecided", 409);
  }
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: approve ? "academics.late.approve" : "academics.late.refuse", targetType: "LateRegistration", targetId: id });
  if (approve) await notify({ userId: row.student.userId, schoolId: c.schoolId, kind: "SYSTEM", titleKey: "academics.notifyLateOpenTitle", bodyKey: "academics.notifyLateOpenBody", bodyVars: { term: row.term.name, until: row.openUntil }, url: "/student/registration" });
  return { changed: true };
}
