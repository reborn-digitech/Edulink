import "server-only";
import type { Prisma } from "@prisma/client";
import type { z } from "zod";
import { exitCreditsEntered, type AttendAgainList, type lateRegistrationsSchema, type RegistrationView, type SeatSaved } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { notify } from "./notify";
import { addDaysToKey, todayKey } from "./dates";
import { isModuleOn } from "./modules";
import { academicsCaller, academicsSettings, currentTerm, divisionNames, nameOf, readExitPoints, readPassingRules, termView, type Caller } from "./academics";
import { creditsOf, slotKey } from "./academics-rules";
import { carryMarks } from "./academics-assessment";
import { attendedAgain, barsStanding, EVER_SHORT } from "./attendance-bars";
import { backlogLapsed } from "./exam-cell-rules";
import { attendAgainOf, collegeDayOf, myAttendAgain } from "./exam-old-papers";
import { paperLimits, sittingKey } from "./marks-carry";
import { collegeZone } from "./on-the-rolls";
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
    select: { schemeId: true, semester: true, yearOfStudy: true, divisionId: true, prn: true, status: true, programme: { select: { code: true, name: true, exitPoints: true } }, scheme: { select: { name: true, passingRules: true } } },
  });
  const term = termId ? await db.academicTerm.findFirst({ where: { id: termId, schoolId: c.schoolId } }) : await currentTerm(c.schoolId, today);
  const roll = seat?.divisionId ? await db.enrollment.findFirst({ where: { studentMembershipId: subject.membershipId, status: "ACTIVE", class: { division: { id: seat.divisionId } } }, select: { rollNumber: true, class: { select: { name: true } } } }) : null;
  const empty: RegistrationView = { studentMembershipId: subject.membershipId, name: subject.name, programme: null, term: term ? termView(term, today) : null, open: false, lateUntil: null, minCredits: 0, maxCredits: 0, chosenCredits: 0, offerings: [], exitPoints: [], creditsEarned: 0 };
  if (!seat || seat.status !== "ACTIVE") return empty;
  const rules = readPassingRules(seat.scheme.passingRules);
  const programme = { code: seat.programme.code, name: seat.programme.name, schemeName: seat.scheme.name, semester: seat.semester, yearOfStudy: seat.yearOfStudy, divisionName: roll?.class.name ?? null, rollNumber: roll?.rollNumber ?? null, prn: seat.prn };
  if (!term) return { ...empty, programme, minCredits: rules.minTermCredits, maxCredits: rules.maxTermCredits, exitPoints: readExitPoints(seat.programme.exitPoints).filter(exitCreditsEntered) };
  const [own, mine, window, attendAgain] = await Promise.all([
    availableOfferings(c.schoolId, term.id, seat.schemeId, seat.semester, seat.divisionId),
    db.courseRegistration.findMany({ where: { studentMembershipId: subject.membershipId, termId: term.id, status: "REGISTERED" }, select: { offeringId: true } }),
    windowOf(c.schoolId, subject.membershipId, term, today),
    myAttendAgain(c.schoolId, today, term, subject.membershipId),
  ]);
  const again = await offeringsAgain(c.schoolId, term.id, subject.membershipId, own, today);
  const offerings = [...own, ...again];
  const chosen = new Set(mine.map((m) => m.offeringId));
  const [faculty, divisions] = await Promise.all([
    db.membership.findMany({ where: { id: { in: offerings.map((o) => o.facultyMembershipId).filter((x): x is string => Boolean(x)) } }, select: { id: true, user: { select: { name: true, preferredName: true } } } }),
    divisionNames(offerings.map((o) => o.divisionId)),
  ]);
  const facultyBy = new Map(faculty.map((f) => [f.id, nameOf(f.user)]));
  const rows = offerings.map((o, i) => ({
    offeringId: o.id,
    courseCode: o.course.code,
    courseName: o.course.name,
    kind: o.course.kind as "CORE",
    credits: creditsOf(o.course),
    facultyName: o.facultyMembershipId ? (facultyBy.get(o.facultyMembershipId) ?? null) : null,
    divisionName: o.divisionId ? (divisions.get(o.divisionId) ?? null) : null,
    seatsLeft: o.capacity === null ? null : Math.max(0, o.capacity - o._count.registrations),
    chosen: chosen.has(o.id),
    required: i < own.length && o.course.kind === "CORE",
    ...(i < own.length ? {} : { again: true, semester: o.course.semester }),
  }));
  const chosenCredits = (list: typeof rows) => list.filter((r) => r.chosen).reduce((n, r) => n + r.credits, 0);
  // Earned credits are the exams module's to say once results are in; until then, nothing is counted.
  return { ...empty, programme, open: window.open, lateUntil: window.lateUntil, minCredits: rules.minTermCredits, maxCredits: rules.maxTermCredits, chosenCredits: chosenCredits(rows.slice(0, own.length)), ...(again.length ? { againCredits: chosenCredits(rows.slice(own.length)) } : {}), ...(attendAgain.length ? { attendAgain } : {}), offerings: rows, exitPoints: readExitPoints(seat.programme.exitPoints).filter(exitCreditsEntered) };
}

/** The offerings a student of this scheme, semester and division may register on in a term. */
async function availableOfferings(schoolId: string, termId: string, schemeId: string, semester: number, divisionId: string | null) {
  return offeringsBy({ schoolId, termId, course: { schemeId, semester }, OR: [{ divisionId: null }, ...(divisionId ? [{ divisionId }] : [])] });
}

const offeringsBy = (where: Prisma.CourseOfferingWhereInput) =>
  db.courseOffering.findMany({
    where,
    select: { id: true, courseId: true, divisionId: true, facultyMembershipId: true, capacity: true, course: { select: { code: true, name: true, kind: true, semester: true, creditsL: true, creditsT: true, creditsP: true } }, slots: { select: { weekday: true, periodId: true, labBatchId: true } }, _count: { select: { registrations: { where: { status: "REGISTERED" } } } } },
    orderBy: [{ course: { kind: "asc" } }, { course: { code: "asc" } }],
  });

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

export async function saveRegistration(ctx: ActiveContext, input: { termId: string; offeringIds: string[]; studentMembershipId?: string }): Promise<RegistrationView> {
  const c = await academicsCaller(ctx, ["STUDENT", "ADMIN"]);
  const subject = await subjectOf(c, input.studentMembershipId);
  const today = todayKey(c.timeZone);
  const term = await db.academicTerm.findFirst({ where: { id: input.termId, schoolId: c.schoolId } });
  if (!term) throw new RuleRefusal("academics.refuseUnknownTerm", 422, undefined, "termId");
  const seat = await db.studentProgramme.findUnique({ where: { studentMembershipId: subject.membershipId }, select: { schemeId: true, semester: true, divisionId: true, status: true, scheme: { select: { passingRules: true } } } });
  if (!seat || seat.status !== "ACTIVE") throw new RuleRefusal("academics.refuseNoSeat", 422);
  const window = await windowOf(c.schoolId, subject.membershipId, term, today);
  if (!window.open) throw new RuleRefusal("academics.refuseWindowClosed", 409, { from: term.registrationOpensOn, to: term.registrationClosesOn });

  const own = await availableOfferings(c.schoolId, term.id, seat.schemeId, seat.semester, seat.divisionId);
  const again = await offeringsAgain(c.schoolId, term.id, subject.membershipId, own, today);
  const isAgain = new Set(again.map((o) => o.id));
  const available = [...own, ...again];
  const byId = new Map(available.map((o) => [o.id, o]));
  const unknown = input.offeringIds.find((id) => !byId.has(id));
  if (unknown) throw new RuleRefusal("academics.refuseNotYourOffering", 422, undefined, "offeringIds");
  // Every core course of the semester is on the list, asked for or not; a core course offered to the
  // student's division wins over the same course shared across divisions. A class attended again is the student's to choose.
  const chosen = new Set(input.offeringIds);
  for (const o of own) if (o.course.kind === "CORE" && ![...chosen].some((id) => byId.get(id)!.courseId === o.courseId)) chosen.add(o.id);
  const set = [...chosen].map((id) => byId.get(id)!);
  // By the course and not its code: a subject attended again may bear the code of another in the student's present scheme.
  if (new Set(set.map((o) => o.courseId)).size !== set.length) throw new RuleRefusal("academics.refuseSameCourseTwice", 422, undefined, "offeringIds");
  const rules = readPassingRules(seat.scheme.passingRules);
  const credits = set.filter((o) => !isAgain.has(o.id)).reduce((n, o) => n + creditsOf(o.course), 0);
  if (credits > rules.maxTermCredits) throw new RuleRefusal("academics.refuseOverCredits", 422, { credits, max: rules.maxTermCredits }, "offeringIds");
  // Not asked of a term in which nothing of the student's semester is taught: the class attended again may be all they are here for.
  if (credits < rules.minTermCredits && (own.length > 0 || again.length === 0)) throw new RuleRefusal("academics.refuseUnderCredits", 422, { credits, min: rules.minTermCredits }, "offeringIds");
  // A lab hour of one batch is that batch's students' hour alone (TA-061): batch A and batch B of a division may sit
  // two courses' labs at one hour, as the timetable allows, and only the student's own batch's hour can clash.
  const batchSlots = set.some((o) => o.slots.some((s) => s.labBatchId));
  const myBatches = batchSlots ? new Set((await db.labBatchMember.findMany({ where: { studentMembershipId: subject.membershipId, untilKey: null }, select: { batchId: true } })).map((b) => b.batchId)) : new Set<string>();
  const seen = new Map<string, (typeof set)[number]>();
  for (const o of set) {
    for (const s of o.slots.filter((x) => !x.labBatchId || myBatches.has(x.labBatchId))) {
      const k = slotKey(s);
      const other = seen.get(k);
      if (other && other.courseId !== o.courseId) throw new RuleRefusal("academics.refuseClash", 409, { a: other.course.code, b: o.course.code }, "offeringIds");
      seen.set(k, o);
    }
  }
  const before = await db.courseRegistration.findMany({ where: { studentMembershipId: subject.membershipId, termId: term.id }, select: { offeringId: true, status: true } });
  const had = new Set(before.filter((b) => b.status === "REGISTERED").map((b) => b.offeringId));
  const adding = set.filter((o) => !had.has(o.id));
  const dropping = [...had].filter((id) => !chosen.has(id));
  const late = !(today >= term.registrationOpensOn && today <= term.registrationClosesOn);
  if (adding.length || dropping.length) {
    await db.$tenantTransaction(async (raw) => {
      const tx = raw as typeof db;
      // In one order whoever registers, as carryRegistrations locks them.
      for (const o of [...adding].sort((a, b) => (a.id < b.id ? -1 : 1))) {
        // Seats are counted under the offering's own row lock, so two students taking the last seat are one taken and one refused.
        await tx.$queryRaw`SELECT 1 FROM "CourseOffering" WHERE "id" = ${o.id} FOR UPDATE`;
        if (o.capacity !== null && (await tx.courseRegistration.count({ where: { offeringId: o.id, status: "REGISTERED" } })) >= o.capacity) throw new RuleRefusal("academics.refuseFull", 409, { course: o.course.code }, "offeringIds");
        await tx.courseRegistration.upsert({
          where: { offeringId_studentMembershipId: { offeringId: o.id, studentMembershipId: subject.membershipId } },
          create: { schoolId: c.schoolId, studentMembershipId: subject.membershipId, offeringId: o.id, termId: term.id, kind: o.course.kind, byUserId: c.userId, late },
          update: { status: "REGISTERED", registeredAt: new Date(), byUserId: c.userId, late },
        });
      }
      if (dropping.length) await tx.courseRegistration.updateMany({ where: { studentMembershipId: subject.membershipId, termId: term.id, offeringId: { in: dropping } }, data: { status: "DROPPED" } });
      await carryMarks(tx, c.schoolId, subject.membershipId, adding.map((o) => o.id));
    });
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.registration", targetType: "Membership", targetId: subject.membershipId, meta: { termId: term.id, added: adding.map((o) => o.course.code), dropped: dropping.length, credits, ...(set.some((o) => isAgain.has(o.id)) ? { again: set.filter((o) => isAgain.has(o.id)).map((o) => o.course.code) } : {}), late, onBehalf: c.role !== "STUDENT" } });
  }
  return viewFor(c, subject, term.id);
}

/* ------------------------------------------------- a change of division */

export type CarriedRegistrations = Required<NonNullable<SeatSaved["registrations"]>>;

/**
 * The student's courses taken along to their division, inside the seat's own transaction (saveSeat): each
 * registration of an unfinished term that stands on another division's class moves to the same course's class of
 * this one (or the one shared across divisions), with the test marks. What registration would refuse stays where it
 * is and is told: a course the division is not offered, a full class, an hour the student already has. So does a
 * class whose internal marks are locked while the old class's are not: the total could then be frozen in neither.
 * The old division's lab batch ends the day before, or on the day of its last register with the student's mark; a
 * batch whose practical stays behind is kept until that course moves too, or its register would lose the student. A
 * class attended again was never of the student's division: it stays, with its batch, and nobody is told of it.
 */
export async function carryRegistrations(tx: typeof db, c: Pick<Caller, "schoolId" | "userId" | "timeZone">, studentMembershipId: string, divisionId: string | null): Promise<CarriedRegistrations> {
  const today = todayKey(c.timeZone);
  const out: CarriedRegistrations = { carried: [], left: [], marksLeft: [] };
  const select = { id: true, courseId: true, termId: true, divisionId: true, capacity: true, course: { select: { code: true, name: true, kind: true, schemeId: true, semester: true } }, slots: { select: { weekday: true, periodId: true, labBatchId: true } }, lock: { select: { id: true } } } as const;
  const regs = await tx.courseRegistration.findMany({ where: { schoolId: c.schoolId, studentMembershipId, status: "REGISTERED", term: { endsOn: { gte: today } } }, select: { id: true, kind: true, late: true, offering: { select } } });
  const others = regs.filter((r) => r.offering.divisionId !== null && r.offering.divisionId !== divisionId);
  const again = new Set((await attendedAgain(c.schoolId, others.map((r) => ({ id: r.id, studentMembershipId, courseId: r.offering.courseId, termId: r.offering.termId, course: r.offering.course })), tx)).map((r) => r.id));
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
        create: { schoolId: c.schoolId, studentMembershipId, offeringId: target.id, termId: target.termId, kind: r.kind, byUserId: c.userId, late: r.late },
        update: { status: "REGISTERED", registeredAt: new Date(), byUserId: c.userId, late: r.late },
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
