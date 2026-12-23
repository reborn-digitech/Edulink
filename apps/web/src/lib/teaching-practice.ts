import "server-only";
import { weeksBetween, type TeachingPracticeDesk } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { streamsOf } from "./streams";
import { formatDateKey, todayKey } from "./dates";
import { deskCaller } from "./duty-desks";
import { currentRecordsYear } from "./stream-records";
import { teachingPracticeSummary } from "./stream-summaries";
import { SEATED_NOW } from "./academics";
import type { ActiveContext } from "./session";

/**
 * TEACHING PRACTICE (an education college's; the duty
 * PRACTICE_TEACHING_COORDINATOR; 5 October 2026). The product counts each
 * final-year student teacher's weeks served against what the NCTE's papers
 * ask of their course (TEACHER_COURSE_PRACTICE): the coordinator keeps the
 * practice schools, posts each student teacher to one for a span of days with
 * the lessons planned, and watches lessons — each observation a row with a
 * grade; the lessons observed are counted from those rows on read, never stored.
 *
 * AMENDED by the owner on 22 December 2026 ("Change both"): the limits kept on
 * 14 November (TA-379), one bar of twenty weeks for every course and a posting
 * that could not be taken back, are gone. "The coordinator can correct or
 * cancel a posting, with a reason. A cancelled one counts for nothing, but
 * stays in the history"; "Each course gets the figure in the Council's rules".
 *
 * The coordinator and the office manage schools and postings; only the
 * coordinator (a FACULTY or HOD holding the duty) records an observation, in
 * their own name. The head reads. A college with no EDUCATION stream is
 * answered with `offered: false` and refused every write (409).
 */

type Tx = typeof db;
const nameOf = (u: { name: string; preferredName: string | null }) => u.preferredName ?? u.name;

async function educationOffered(schoolId: string): Promise<boolean> {
  return (await streamsOf(schoolId)).includes("EDUCATION");
}

/** The student teachers: ACTIVE seats on an EDUCATION programme, or at a college whose only stream is education, every active seat. */
async function studentTeachers(schoolId: string) {
  const [streams, seats] = await Promise.all([streamsOf(schoolId), db.studentProgramme.findMany({ where: { schoolId, ...SEATED_NOW }, select: { studentMembershipId: true, programme: { select: { code: true, stream: true } }, student: { select: { user: { select: { name: true, preferredName: true } } } } } })]);
  const onlyEducation = streams.length === 1 && streams[0] === "EDUCATION";
  const education = seats.filter((s) => s.programme.stream === "EDUCATION");
  return (education.length || !onlyEducation ? education : seats).map((s) => ({ membershipId: s.studentMembershipId, name: nameOf(s.student.user), programmeCode: s.programme.code })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function teachingPracticeDesk(ctx: ActiveContext): Promise<TeachingPracticeDesk> {
  const c = await deskCaller(ctx, "PRACTICE_TEACHING_COORDINATOR", "ACADEMICS");
  const school = await db.school.findUniqueOrThrow({ where: { id: c.schoolId }, select: { timezone: true } });
  const offered = await educationOffered(c.schoolId);
  const [schools, postings, students, summary] = await Promise.all([
    db.practiceSchool.findMany({ where: { schoolId: c.schoolId, archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, udise: true, contact: true, _count: { select: { postings: { where: { cancelledAt: null } } } } } }),
    db.teachingPracticePosting.findMany({ where: { schoolId: c.schoolId }, orderBy: [{ fromKey: "desc" }], take: 500, select: { id: true, studentMembershipId: true, practiceSchoolId: true, fromKey: true, toKey: true, lessonsPlanned: true, cancelledAt: true, cancelledByUserId: true, cancelReason: true, practiceSchool: { select: { name: true } }, student: { select: { user: { select: { name: true, preferredName: true } } } }, observations: { orderBy: { at: "asc" }, select: { id: true, at: true, observerMembershipId: true, grade: true, note: true } } } }),
    offered ? studentTeachers(c.schoolId) : Promise.resolve([]),
    teachingPracticeSummary(c.schoolId, currentRecordsYear(school.timezone)),
  ]);
  const observerIds = [...new Set(postings.flatMap((p) => p.observations.map((o) => o.observerMembershipId)))];
  const observers = observerIds.length ? await db.membership.findMany({ where: { id: { in: observerIds } }, select: { id: true, user: { select: { name: true, preferredName: true } } } }) : [];
  const observerName = new Map(observers.map((o) => [o.id, nameOf(o.user)]));
  const cancellerIds = [...new Set(postings.flatMap((p) => (p.cancelledByUserId ? [p.cancelledByUserId] : [])))];
  const cancellers = cancellerIds.length ? await db.user.findMany({ where: { id: { in: cancellerIds } }, select: { id: true, name: true, preferredName: true } }) : [];
  const cancellerName = new Map(cancellers.map((u) => [u.id, nameOf(u)]));
  return {
    offered,
    canManage: offered && (c.role === "ADMIN" || c.holder),
    canObserve: offered && c.holder,
    schools: schools.map((s) => ({ id: s.id, name: s.name, udise: s.udise, contact: s.contact, postings: s._count.postings })),
    postings: postings.map((p) => ({
      id: p.id,
      studentMembershipId: p.studentMembershipId,
      studentName: nameOf(p.student.user),
      practiceSchoolId: p.practiceSchoolId,
      practiceSchoolName: p.practiceSchool.name,
      from: p.fromKey,
      to: p.toKey,
      weeks: p.cancelledAt ? 0 : weeksBetween(p.fromKey, p.toKey),
      lessonsPlanned: p.lessonsPlanned,
      cancelled: p.cancelledAt ? { on: todayKey(school.timezone, p.cancelledAt), byName: cancellerName.get(p.cancelledByUserId ?? "") ?? "", reason: p.cancelReason ?? "" } : null,
      observations: p.observations.map((o) => ({ id: o.id, at: o.at, observerName: observerName.get(o.observerMembershipId) ?? "", grade: o.grade as "A", note: o.note })),
    })),
    students,
    summary,
  };
}

async function manager(ctx: ActiveContext) {
  const c = await deskCaller(ctx, "PRACTICE_TEACHING_COORDINATOR", "ACADEMICS", ["ADMIN"]);
  if (!(await educationOffered(c.schoolId))) throw new RuleRefusal("duties.teachingPractice.refuseNotEducation", 409);
  return c;
}

/**
 * A practice school added or corrected by the coordinator or the office; a second school of the same name is refused, and
 * so is a UDISE code that another of the college's practice schools holds. Two schools that shared a code before the
 * rule can still have their name and contact put right. One save at a time for a college: nothing in the database keeps two
 * people from giving one code to two schools at once.
 */
export async function savePracticeSchool(ctx: ActiveContext, input: { id?: string; name: string; udise: string | null; contact: string }): Promise<{ id: string }> {
  const c = await manager(ctx);
  const name = input.name.trim();
  const data = { name, udise: input.udise, contact: input.contact.trim() };
  const id = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`practice-schools:${c.schoolId}`}))`;
    const others = { schoolId: c.schoolId, ...(input.id ? { NOT: { id: input.id } } : {}) };
    if (await tx.practiceSchool.findFirst({ where: { ...others, name }, select: { id: true } })) throw new RuleRefusal("duties.teachingPractice.refuseDuplicateSchool", 409, undefined, "name");
    const was = input.id ? await tx.practiceSchool.findFirst({ where: { id: input.id, schoolId: c.schoolId }, select: { udise: true } }) : null;
    const holder = input.udise && input.udise !== was?.udise ? await tx.practiceSchool.findFirst({ where: { ...others, udise: input.udise, archivedAt: null }, select: { name: true } }) : null;
    if (holder) throw new RuleRefusal("duties.teachingPractice.refuseDuplicateUdise", 409, { name: holder.name }, "udise");
    if (!input.id) return (await tx.practiceSchool.create({ data: { schoolId: c.schoolId, ...data }, select: { id: true } })).id;
    const done = await tx.practiceSchool.updateMany({ where: { id: input.id, schoolId: c.schoolId }, data });
    if (!done.count) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    return input.id;
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "duties.teachingPractice.school", targetType: "PracticeSchool", targetId: id, meta: { edit: Boolean(input.id), udise: Boolean(input.udise) } });
  return { id };
}

/** A student teacher posted to a practice school for a span of days; two postings of one student may not overlap (a cancelled one holds no days). */
export async function savePracticePosting(ctx: ActiveContext, input: { id?: string; studentMembershipId: string; practiceSchoolId: string; from: string; to: string; lessonsPlanned: number }): Promise<{ id: string }> {
  const c = await manager(ctx);
  if (input.to < input.from) throw new RuleRefusal("duties.teachingPractice.refuseDates", 422, undefined, "to");
  // TA-379: a posting longer than a year is a typing slip (a year typed wrong), refused as one: its last day may not be
  // the first day's date a year on, or later (compared as keys, so 29 February's year on is 1 March).
  if (input.to >= `${Number(input.from.slice(0, 4)) + 1}${input.from.slice(4)}`) throw new RuleRefusal("duties.teachingPractice.refuseTooLong", 422, undefined, "to");
  const was = input.id ? await db.teachingPracticePosting.findFirst({ where: { id: input.id, schoolId: c.schoolId }, select: { studentMembershipId: true, practiceSchoolId: true, fromKey: true, toKey: true, cancelledAt: true, _count: { select: { observations: true } } } }) : null;
  if (input.id && !was) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (was?.cancelledAt) throw new RuleRefusal("duties.teachingPractice.refuseCancelled", 409);
  // A student who has since left keeps their postings, so one of those can still be put right.
  const own = was?.studentMembershipId === input.studentMembershipId;
  const [student, place] = await Promise.all([
    db.membership.findFirst({ where: { id: input.studentMembershipId, schoolId: c.schoolId, role: "STUDENT", ...(own ? {} : { status: "ACTIVE", leftAt: null }) }, select: { id: true } }),
    db.practiceSchool.findFirst({ where: { id: input.practiceSchoolId, schoolId: c.schoolId, archivedAt: null }, select: { id: true } }),
  ]);
  if (!student) throw new RuleRefusal("duties.teachingPractice.refuseStudent", 422, undefined, "studentMembershipId");
  // The return counts every posting, so a place goes to those the page offers and no other student (COUNCIL-17).
  if (!own && !(await studentTeachers(c.schoolId)).some((s) => s.membershipId === student.id)) throw new RuleRefusal("duties.teachingPractice.refuseNotStudentTeacher", 422, undefined, "studentMembershipId");
  if (!place) throw new RuleRefusal("duties.teachingPractice.refuseSchool", 422, undefined, "practiceSchoolId");
  const overlap = await db.teachingPracticePosting.findFirst({ where: { schoolId: c.schoolId, cancelledAt: null, studentMembershipId: student.id, fromKey: { lte: input.to }, toKey: { gte: input.from }, ...(input.id ? { NOT: { id: input.id } } : {}) }, select: { id: true } });
  if (overlap) throw new RuleRefusal("duties.teachingPractice.refuseOverlap", 409, undefined, "from");
  const data = { studentMembershipId: student.id, practiceSchoolId: place.id, fromKey: input.from, toKey: input.to, lessonsPlanned: input.lessonsPlanned };
  let id = input.id;
  if (id && was) {
    // A posting with observed lessons keeps whose it is (TA-381): the grades were given to its student, so the student
    // stays and the days must still hold every observation; the school, the lessons planned and a wider span may change.
    if (was._count.observations > 0) {
      if (was.studentMembershipId !== student.id) throw new RuleRefusal("duties.teachingPractice.refusePostingObserved", 409, { count: was._count.observations }, "studentMembershipId");
      const outside = await db.lessonObservation.findFirst({ where: { postingId: id, OR: [{ at: { lt: input.from } }, { at: { gt: input.to } }] }, orderBy: { at: "asc" }, select: { at: true } });
      if (outside) throw new RuleRefusal("duties.teachingPractice.refuseLessonOutside", 409, { day: formatDateKey(outside.at, { dateStyle: "medium" }) }, outside.at < input.from ? "from" : "to");
    }
    const done = await db.teachingPracticePosting.updateMany({ where: { id, schoolId: c.schoolId, cancelledAt: null }, data });
    if (!done.count) throw new RuleRefusal("duties.teachingPractice.refuseCancelled", 409);
  } else id = (await db.teachingPracticePosting.create({ data: { schoolId: c.schoolId, createdByUserId: c.userId, ...data }, select: { id: true } })).id;
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "duties.teachingPractice.posting", targetType: "TeachingPracticePosting", targetId: id, meta: { weeks: weeksBetween(input.from, input.to), lessonsPlanned: input.lessonsPlanned, edit: Boolean(input.id), ...(was ? { wasFrom: was.fromKey, wasTo: was.toKey, wasPracticeSchoolId: was.practiceSchoolId } : {}) } });
  return { id };
}

/**
 * A posting that fell through, cancelled with a reason by whoever may write postings: the row and its lessons stay as
 * history, and count for nothing from now on. A return already filed is a stored file and stays as it was. Final: the
 * student is posted anew if the posting stands after all.
 */
export async function cancelPracticePosting(ctx: ActiveContext, postingId: string, input: { reason: string }): Promise<{ id: string }> {
  const c = await manager(ctx);
  const done = await db.teachingPracticePosting.updateMany({ where: { id: postingId, schoolId: c.schoolId, cancelledAt: null }, data: { cancelledAt: new Date(), cancelledByUserId: c.userId, cancelReason: input.reason.trim() } });
  if (!done.count) {
    if (await db.teachingPracticePosting.count({ where: { id: postingId, schoolId: c.schoolId } })) throw new RuleRefusal("duties.teachingPractice.refuseCancelled", 409);
    throw new AccessError("access.entryNotFound", "NOT_FOUND");
  }
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "duties.teachingPractice.cancel", targetType: "TeachingPracticePosting", targetId: postingId });
  return { id: postingId };
}

/**
 * A lesson watched by the coordinator, in their own name: on a day of the posting, not in the future. With `id`, one
 * already recorded is corrected and set under this posting, so a lesson given to the wrong student moves to the right
 * one's. The grade and the note stay the observer's own: another holder of the duty may move the lesson, not re-grade it.
 */
export async function addLessonObservation(ctx: ActiveContext, postingId: string, input: { id?: string; at: string; grade: string; note: string }): Promise<{ id: string }> {
  const c = await deskCaller(ctx, "PRACTICE_TEACHING_COORDINATOR", "ACADEMICS", []);
  if (!(await educationOffered(c.schoolId))) throw new RuleRefusal("duties.teachingPractice.refuseNotEducation", 409);
  const posting = await db.teachingPracticePosting.findFirst({ where: { id: postingId, schoolId: c.schoolId }, select: { id: true, fromKey: true, toKey: true, cancelledAt: true } });
  if (!posting) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (posting.cancelledAt) throw new RuleRefusal("duties.teachingPractice.refuseCancelled", 409);
  const school = await db.school.findUniqueOrThrow({ where: { id: c.schoolId }, select: { timezone: true } });
  if (input.at < posting.fromKey || input.at > posting.toKey || input.at > todayKey(school.timezone)) throw new RuleRefusal("duties.teachingPractice.refuseObservationDay", 422, undefined, "at");
  if (input.id) {
    const was = await db.lessonObservation.findFirst({ where: { id: input.id, schoolId: c.schoolId }, select: { postingId: true, at: true, grade: true, note: true, observerMembershipId: true } });
    if (!was) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    const note = input.note.trim();
    if (was.observerMembershipId !== c.membershipId && (was.grade !== input.grade || was.note !== note)) throw new RuleRefusal("duties.teachingPractice.refuseOthersGrade", 409, undefined, "grade");
    await db.lessonObservation.updateMany({ where: { id: input.id, schoolId: c.schoolId }, data: { postingId: posting.id, at: input.at, grade: input.grade, note } });
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "duties.teachingPractice.correctLesson", targetType: "LessonObservation", targetId: input.id, meta: { fromPostingId: was.postingId, toPostingId: posting.id, fromDay: was.at, toDay: input.at, fromGrade: was.grade, toGrade: input.grade, noteChanged: was.note !== note } });
    return { id: input.id };
  }
  const row = await db.lessonObservation.create({ data: { schoolId: c.schoolId, postingId: posting.id, at: input.at, observerMembershipId: c.membershipId, grade: input.grade, note: input.note.trim() }, select: { id: true } });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "duties.teachingPractice.observe", targetType: "TeachingPracticePosting", targetId: posting.id, meta: { grade: input.grade } });
  return row;
}
