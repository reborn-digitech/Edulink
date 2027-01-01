import "server-only";
import { db } from "./db";
import { RuleRefusal } from "./rule-refusal";
import { todayKey } from "./dates";
import { schoolDayOn } from "./holidays";
import { teacherOfLecture } from "./lecture-teacher";
import { memberOn } from "./stream-records";

/**
 * WHETHER A CLASS OF ONE DAY FITS (ACAD-14): an extra class, or one recorded as not held and put back, against the
 * classes that stand on that day. The weekly timetable's own check (saveTimetableSlot) reads the week; this one the day.
 */
type Tx = typeof db;

export type DayClass = { id?: string; schoolId: string; offeringId: string; dateKey: string; startMinute: number; endMinute: number; kind: string; roomId: string | null; labBatchId: string | null; teacher: string | null };

/** The room a class is in: its own, else the course's; a field visit is in none unless one was chosen. */
export const roomOfClass = (l: { kind: string; roomId: string | null; offering: { roomId: string | null } }): string | null => l.roomId ?? (l.kind === "FIELD_VISIT" ? null : l.offering.roomId);

/** One day's extra classes are written one at a time at a college, so that two at once cannot both find the room free. The course is held first, as the timetable's own save holds it. */
export async function lockClassDay(tx: Tx, c: Pick<DayClass, "schoolId" | "offeringId" | "dateKey">): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "CourseOffering" WHERE "id" = ${c.offeringId} FOR UPDATE`;
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`class-day:${c.schoolId}:${c.dateKey}`}))`;
}

/**
 * Whether the hours of the timetable that nobody has marked stand in the way on a day. Not on one already past, when
 * they may never have been held, nor on one the college has closed since they were made.
 */
export const unmarkedHoursStand = async (c: { schoolId: string; timeZone: string }, dateKey: string): Promise<boolean> => dateKey >= todayKey(c.timeZone) && (await schoolDayOn(c.schoolId, dateKey)).open;

/** A moot court or a day of training takes the place of the day's hours: only a marked class of its own course, or another added by hand, keeps it out. */
export async function refuseSingleOverlap(tx: Tx, k: Omit<DayClass, "teacher">): Promise<void> {
  const there = await tx.lecture.findFirst({ where: { offeringId: k.offeringId, dateKey: k.dateKey, cancelledAt: null, startMinute: { lt: k.endMinute }, endMinute: { gt: k.startMinute }, ...(k.id ? { NOT: { id: k.id } } : {}), OR: [{ slotId: null }, { attendance: { some: {} } }] }, select: { id: true } });
  if (there) throw new RuleRefusal("academics.refuseSingleOverlap", 409, undefined, "startMinute");
}

/**
 * Refused where the course, its teacher, the room, the division or a student has another class at that time, or the
 * room is too small. `unmarkedStand` is unmarkedHoursStand's answer for the day, read before the transaction. The day's own classes must have been made first (ensureLecturesForDay).
 */
export async function refuseClassClash(tx: Tx, k: DayClass, unmarkedStand: boolean): Promise<void> {
  const offering = await tx.courseOffering.findUniqueOrThrow({ where: { id: k.offeringId }, select: { divisionId: true, roomId: true, course: { select: { kind: true } } } });
  const there = await tx.lecture.findMany({
    where: { schoolId: k.schoolId, dateKey: k.dateKey, cancelledAt: null, startMinute: { lt: k.endMinute }, endMinute: { gt: k.startMinute }, ...(k.id ? { NOT: { id: k.id } } : {}), ...(unmarkedStand ? {} : { OR: [{ slotId: null }, { attendance: { some: {} } }] }) },
    select: { offeringId: true, kind: true, roomId: true, labBatchId: true, facultyMembershipId: true, substituteMembershipId: true, offering: { select: { divisionId: true, roomId: true, facultyMembershipId: true, course: { select: { code: true, kind: true } } } } },
    orderBy: [{ startMinute: "asc" }, { id: "asc" }],
  });
  const twoBatches = (o: (typeof there)[number]) => k.labBatchId !== null && o.labBatchId !== null && o.labBatchId !== k.labBatchId;
  const roomId = roomOfClass({ kind: k.kind, roomId: k.roomId, offering });
  for (const o of there) {
    const vars = { course: o.offering.course.code };
    if (o.offeringId === k.offeringId && !twoBatches(o)) throw new RuleRefusal("academics.refuseExtraOwnHour", 409, undefined, "startMinute");
    if (k.teacher && (o.substituteMembershipId ?? teacherOfLecture(o)) === k.teacher) throw new RuleRefusal("academics.refuseExtraTeacher", 409, vars, "startMinute");
    if (roomId && roomOfClass(o) === roomId) throw new RuleRefusal("academics.refuseRoomClash", 409, vars, "roomId");
    if (offering.divisionId && o.offering.divisionId === offering.divisionId && (offering.course.kind === "CORE" || o.offering.course.kind === "CORE") && !twoBatches(o)) throw new RuleRefusal("academics.refuseDivisionClash", 409, vars, "startMinute");
  }
  const mine = (await tx.courseRegistration.findMany({ where: { offeringId: k.offeringId, status: "REGISTERED", student: { leftAt: null, ...(k.labBatchId ? { labBatchSeats: { some: { batchId: k.labBatchId, ...memberOn(k.dateKey) } } } : {}) } }, select: { studentMembershipId: true } })).map((r) => r.studentMembershipId);
  const others = there.filter((o) => o.offeringId !== k.offeringId);
  if (others.length && mine.length) {
    // A student registered on another course is in its class at that hour, unless the class is a batch's they are not of.
    const both = await tx.courseRegistration.findMany({
      where: { studentMembershipId: { in: mine }, status: "REGISTERED", OR: others.map((o) => ({ offeringId: o.offeringId, ...(o.labBatchId ? { student: { labBatchSeats: { some: { batchId: o.labBatchId, ...memberOn(k.dateKey) } } } } : {}) })) },
      select: { studentMembershipId: true },
      distinct: ["studentMembershipId"],
    });
    if (both.length) throw new RuleRefusal(both.length === 1 ? "academics.refuseStudentClashOne" : "academics.refuseStudentClash", 409, { count: both.length }, "startMinute");
  }
  if (roomId) {
    const room = await tx.room.findUniqueOrThrow({ where: { id: roomId }, select: { capacity: true } });
    if (mine.length > room.capacity) throw new RuleRefusal("academics.refuseRoomTooSmall", 409, { capacity: room.capacity, need: mine.length }, "roomId");
  }
}
