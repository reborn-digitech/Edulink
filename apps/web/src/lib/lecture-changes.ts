import "server-only";
import type { LectureRow, LectureTaught } from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { RuleRefusal } from "./rule-refusal";
import { isDateKey, todayKey } from "./dates";
import { academicsCaller, ensureLecturesForDay } from "./academics";
import { closedStudents, holdForms, isSingle, lectureFor, lectureRows, LECTURE_SELECT, singleCourse, writeTaught } from "./academics-attendance";
import { teacherOfLecture } from "./lecture-teacher";
import { lockClassDay, refuseClassClash, refuseSingleOverlap, unmarkedHoursStand } from "./lecture-clash";
import { tellClass } from "./lecture-notices";
import type { ActiveContext } from "./session";

/**
 * A CLASS THAT WAS NOT HELD, PUT BACK, AND WHAT WAS TAUGHT (ACAD-14, 29 December 2026), for whoever marks it: its
 * teacher, the one standing in or the head of department.
 *
 * Not held is `cancelledAt` with a reason: every count already leaves out a class that has the first, its marks stay
 * in the database and count for nobody, and the register prints the reason. Taken off as a mistake
 * (removeSingleClass) is `cancelledAt` with no reason, and is not printed. Neither is done, nor undone, once a student
 * marked in the class has sent the exam form for a day on or after it: the form was decided on those marks.
 */

/** The students marked in a class, whose exam forms are held until the change is written; refused where one is in. */
async function refuseSentForms(tx: typeof db, c: { schoolId: string; timeZone: string }, lecture: { id: string; dateKey: string; offering: { termId: string } }): Promise<void> {
  const marked = (await tx.lectureAttendance.findMany({ where: { lectureId: lecture.id }, select: { studentMembershipId: true } })).map((m) => m.studentMembershipId).sort();
  await holdForms(tx, c.schoolId, lecture.offering.termId, marked);
  if ((await closedStudents(tx, c, lecture.offering.termId, lecture.dateKey, marked)).size) throw new RuleRefusal("academics.refuseNotHeldFormSent", 409);
}

/** Record that a class was not held, or will not be. A second press changes nothing and tells nobody again. */
export async function cancelLecture(ctx: ActiveContext, lectureId: string, input: { reason: string }): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const { lecture } = await lectureFor(c, lectureId, "mark");
  const changed = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    // The class first, so no mark is written between the reading of its marks and its going (markLecture holds the same row).
    const { count } = await tx.lecture.updateMany({ where: { id: lectureId, cancelledAt: null }, data: { cancelledAt: new Date(), cancelReason: input.reason } });
    if (!count) return false;
    await refuseSentForms(tx, c, lecture);
    return true;
  });
  if (changed) {
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.lecture.cancel", targetType: "Lecture", targetId: lectureId, meta: { offeringId: lecture.offeringId, dateKey: lecture.dateKey, kind: lecture.kind } });
    await tellClass(c, lecture, "NOT_HELD");
  }
  return { changed };
}

/** Put back a class recorded as not held: its marks count again. Refused where the hour has been taken since. */
export async function restoreLecture(ctx: ActiveContext, lectureId: string): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const { lecture } = await lectureFor(c, lectureId, "mark");
  if (lecture.cancelledAt && lecture.dateKey >= todayKey(c.timeZone)) await ensureLecturesForDay(c.schoolId, lecture.dateKey);
  const unmarkedStand = await unmarkedHoursStand(c, lecture.dateKey);
  const changed = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const entry = { id: lecture.id, schoolId: c.schoolId, offeringId: lecture.offeringId, dateKey: lecture.dateKey, startMinute: lecture.startMinute, endMinute: lecture.endMinute, kind: lecture.kind, roomId: lecture.roomId, labBatchId: lecture.labBatchId };
    await lockClassDay(tx, entry);
    const { count } = await tx.lecture.updateMany({ where: { id: lectureId, cancelledAt: { not: null }, cancelReason: { not: null } }, data: { cancelledAt: null, cancelReason: null } });
    if (!count) return false;
    await refuseSentForms(tx, c, lecture);
    // A moot court or a training day comes back as it was added: beside other classes, never over one of its own course.
    if (isSingle(lecture.kind)) await refuseSingleOverlap(tx, entry);
    else await refuseClassClash(tx, { ...entry, teacher: lecture.substituteMembershipId ?? teacherOfLecture(lecture) }, unmarkedStand);
    return true;
  });
  if (changed) {
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.lecture.restore", targetType: "Lecture", targetId: lectureId, meta: { offeringId: lecture.offeringId, dateKey: lecture.dateKey, kind: lecture.kind } });
    await tellClass(c, lecture, "BACK");
  }
  return { changed };
}

/** The topic of a class, and what kind it was, without its marks: for one already marked whose students have sent their forms, or to correct a word. */
export async function saveLectureTopic(ctx: ActiveContext, lectureId: string, taught: LectureTaught): Promise<{ changed: boolean; topicKept?: string }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const { lecture } = await lectureFor(c, lectureId, "mark");
  if (lecture.cancelledAt) throw new RuleRefusal("academics.refuseCancelled", 409);
  if (lecture.dateKey > todayKey(c.timeZone)) throw new RuleRefusal("academics.refuseFutureLecture", 409);
  const r = await writeTaught(db, lectureId, taught);
  if (r.changed) await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.lecture.topic", targetType: "Lecture", targetId: lectureId, meta: { offeringId: lecture.offeringId, dateKey: lecture.dateKey } });
  return r;
}

/** One course's classes on a day of its term, made from the timetable on first read, so that one still to come can be recorded as not held. */
export async function classesOfDay(ctx: ActiveContext, offeringId: string, dateKey: string): Promise<LectureRow[]> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const o = await singleCourse(c, offeringId);
  if (!o.mine || !isDateKey(dateKey) || dateKey < o.term.startsOn || dateKey > o.term.endsOn) return [];
  await ensureLecturesForDay(c.schoolId, dateKey, [o.id]);
  return lectureRows(await db.lecture.findMany({ where: { schoolId: c.schoolId, offeringId: o.id, dateKey, cancelledAt: null }, select: LECTURE_SELECT, orderBy: [{ startMinute: "asc" }, { id: "asc" }] }), c.membershipId);
}
