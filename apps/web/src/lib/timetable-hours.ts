import "server-only";
import { db } from "./db";
import { addDaysToKey } from "./dates";
import { writeJson } from "./json";
import { readHourTeachersBefore } from "./lecture-teacher";
import { slotKey } from "./academics-rules";
import { RuleRefusal } from "./rule-refusal";

/**
 * THE HOURS OF A COLLEGE'S WEEK (ACAD-15): the one place that says whether an hour fits a term's timetable, and that
 * writes it. An hour typed on the page, a term's week copied and a sheet pasted all ask here (academics.ts
 * saveTimetableSlot, academics-week.ts), under the term's row lock (`lockWeek`).
 *
 * An hour of a course holds one entry for the whole division, or one for each laboratory batch, each with a room and a
 * teacher of its own. The database cannot keep a whole-division entry from standing twice or beside a batch's, as it
 * counts no two nulls alike, so that rule is here.
 */
type Tx = typeof db;

export type WeekHour = { id: string | null; offeringId: string; weekday: number; periodId: string; kind: string; roomId: string | null; labBatchId: string | null; /** The hour's own teacher; null is the course's. */ facultyMembershipId: string | null };
type StandingHour = WeekHour & { teachersBeforeJson: string | null };
type WeekCourse = { code: string; kind: string; divisionId: string | null; teacher: string | null; roomId: string | null; registered: Set<string> };
export type Week = {
  hours: Map<string, StandingHour[]>;
  courses: Map<string, WeekCourse>;
  batches: Map<string, { name: string; divisionId: string; members: Set<string> }>;
  rooms: Map<string, { name: string; capacity: number }>;
  /** Students seated in a division. */
  seated: Map<string, number>;
};

/** The term first, as saveOffering holds it: two hours given to one teacher at one moment are saved one after the other, and the second sees the first. */
export async function lockWeek(tx: Tx, termId: string, offeringIds: readonly string[]): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "AcademicTerm" WHERE "id" = ${termId} FOR NO KEY UPDATE`;
  if (offeringIds.length) await tx.$queryRaw`SELECT "id" FROM "CourseOffering" WHERE "id" = ANY(${[...offeringIds].sort()}) ORDER BY "id" FOR UPDATE`;
}

/** A term's week as the checks read it: whole, or some hours of it with the course to stand there. */
export async function readWeek(tx: Tx, schoolId: string, termId: string, only?: { hours: readonly { weekday: number; periodId: string }[]; offeringId: string }): Promise<Week> {
  const slots = await tx.offeringSlot.findMany({ where: { schoolId, offering: { termId }, ...(only ? { OR: only.hours.map((h) => ({ weekday: h.weekday, periodId: h.periodId })) } : {}) }, select: { id: true, offeringId: true, weekday: true, periodId: true, kind: true, roomId: true, labBatchId: true, facultyMembershipId: true, teachersBeforeJson: true }, orderBy: { id: "asc" } });
  const courses = await tx.courseOffering.findMany({ where: { schoolId, termId, ...(only ? { id: { in: [...new Set([only.offeringId, ...slots.map((s) => s.offeringId)])] } } : {}) }, select: { id: true, divisionId: true, facultyMembershipId: true, roomId: true, course: { select: { code: true, kind: true } }, registrations: { where: { status: "REGISTERED" }, select: { studentMembershipId: true } } } });
  const divisions = [...new Set(courses.map((c) => c.divisionId).filter((x): x is string => x !== null))];
  const [batches, rooms, seats] = await Promise.all([
    divisions.length ? tx.labBatch.findMany({ where: { schoolId, divisionId: { in: divisions } }, select: { id: true, name: true, divisionId: true, members: { where: { untilKey: null }, select: { studentMembershipId: true } } } }) : [],
    tx.room.findMany({ where: { schoolId }, select: { id: true, name: true, capacity: true } }),
    divisions.length ? tx.division.findMany({ where: { id: { in: divisions } }, select: { id: true, class: { select: { _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } } } } }) : [],
  ]);
  const week: Week = {
    hours: new Map(),
    courses: new Map(courses.map((c) => [c.id, { code: c.course.code, kind: c.course.kind, divisionId: c.divisionId, teacher: c.facultyMembershipId, roomId: c.roomId, registered: new Set(c.registrations.map((r) => r.studentMembershipId)) }])),
    batches: new Map(batches.map((b) => [b.id, { name: b.name, divisionId: b.divisionId, members: new Set(b.members.map((m) => m.studentMembershipId)) }])),
    rooms: new Map(rooms.map((r) => [r.id, r])),
    seated: new Map(seats.map((d) => [d.id, d.class._count.enrollments])),
  };
  for (const s of slots) stand(week, s);
  return week;
}

const stand = (week: Week, h: StandingHour) => week.hours.set(slotKey(h), [...(week.hours.get(slotKey(h)) ?? []), h]);
/** The entry of the same course, hour and batch, which this one would be written over. */
export const standingAt = (week: Week, h: WeekHour): StandingHour | undefined => week.hours.get(slotKey(h))?.find((x) => x.offeringId === h.offeringId && x.labBatchId === h.labBatchId);
export const teacherOfHour = (week: Week, h: WeekHour): string | null => h.facultyMembershipId ?? week.courses.get(h.offeringId)?.teacher ?? null;
export const roomOfHour = (week: Week, h: WeekHour): string | null => h.roomId ?? week.courses.get(h.offeringId)?.roomId ?? null;

/**
 * Why an hour does not fit, or null: its batch is not the division's, the hour is taken by the course itself, by its
 * teacher, its room, its division or one of its students, or the room is too small. Two electives shared across
 * divisions may sit at one hour, that is what a shared elective is, so long as no student is on both.
 */
export function refuseHour(week: Week, h: WeekHour): RuleRefusal | null {
  const course = week.courses.get(h.offeringId)!;
  const batch = h.labBatchId ? week.batches.get(h.labBatchId) : undefined;
  if (h.labBatchId && (!batch || h.kind !== "LAB" || batch.divisionId !== course.divisionId)) return new RuleRefusal("streamRecords.refuseBatch", 422, undefined, "labBatchId");
  const teacher = teacherOfHour(week, h);
  const room = roomOfHour(week, h);
  const there = (week.hours.get(slotKey(h)) ?? []).filter((x) => x !== standingAt(week, h));
  for (const x of there.filter((o) => o.offeringId === h.offeringId)) {
    if (!x.labBatchId) return new RuleRefusal("academics.refuseHourWhole", 409, undefined, "labBatchId");
    const vars = { batch: week.batches.get(x.labBatchId)?.name ?? "" };
    if (!h.labBatchId) return new RuleRefusal("academics.refuseHourBatches", 409, vars, "labBatchId");
    if (teacher && teacherOfHour(week, x) === teacher) return new RuleRefusal("academics.refuseBatchTeacher", 409, vars, "facultyMembershipId");
    if (room && roomOfHour(week, x) === room) return new RuleRefusal("academics.refuseBatchRoom", 409, vars, "roomId");
  }
  const others = there.filter((o) => o.offeringId !== h.offeringId);
  const here = batch?.members ?? course.registered;
  const clash = new Set<string>();
  for (const x of others) {
    const other = week.courses.get(x.offeringId)!;
    const vars = { course: other.code };
    if (teacher && teacherOfHour(week, x) === teacher) return new RuleRefusal("academics.refuseFacultyClash", 409, vars, h.facultyMembershipId ? "facultyMembershipId" : "periodId");
    if (room && roomOfHour(week, x) === room) return new RuleRefusal("academics.refuseRoomClash", 409, vars, "roomId");
    // Two different batches of one division at one hour, batch A in one laboratory and batch B in another, do not clash as a division.
    const twoBatches = h.labBatchId !== null && x.labBatchId !== null && x.labBatchId !== h.labBatchId;
    if (course.divisionId && other.divisionId === course.divisionId && (course.kind === "CORE" || other.kind === "CORE") && !twoBatches) return new RuleRefusal("academics.refuseDivisionClash", 409, vars, "periodId");
    const of = x.labBatchId ? week.batches.get(x.labBatchId)?.members : undefined;
    if (course.registered.size) for (const s of here) if (other.registered.has(s) && (!of || of.has(s))) clash.add(s);
  }
  if (clash.size) return new RuleRefusal(clash.size === 1 ? "academics.refuseStudentClashOne" : "academics.refuseStudentClash", 409, { count: clash.size }, "periodId");
  const size = room ? week.rooms.get(room) : undefined;
  if (size) {
    const need = batch ? batch.members.size : Math.max(course.registered.size, course.divisionId ? (week.seated.get(course.divisionId) ?? 0) : 0);
    if (need > size.capacity) return new RuleRefusal("academics.refuseRoomTooSmall", 409, { capacity: size.capacity, need }, "roomId");
  }
  return null;
}

/** Puts an hour on the week that is read, and writes nothing: the lines of a sheet are checked against those before them too. */
export function placeOn(week: Week, h: WeekHour): void {
  const there = standingAt(week, h);
  if (there) Object.assign(there, h, { id: there.id });
  else stand(week, { ...h, teachersBeforeJson: null });
}

/** Whether what stands is what is asked: writing it would change nothing. */
export const sameHour = (a: WeekHour, b: WeekHour): boolean => a.kind === b.kind && a.roomId === b.roomId && a.labBatchId === b.labBatchId && a.facultyMembershipId === b.facultyMembershipId;

/**
 * Who had an hour before it changes hands today, kept beside it: a past day's lecture may still be made late, and is
 * theirs. Two changes of one day leave nobody a day in between, so nobody is written for it.
 */
function before(h: { facultyMembershipId: string | null; teachersBeforeJson: string | null }, today: string, termStart: string): { teachersBeforeJson?: string } {
  const past = readHourTeachersBefore(h.teachersBeforeJson);
  const until = addDaysToKey(today, -1);
  if (until < termStart || past.at(-1)?.until === until) return {};
  return { teachersBeforeJson: writeJson([...past, { membershipId: h.facultyMembershipId, until }].slice(-60)) };
}

/**
 * Writes hours that `refuseHour` let through, and puts them on `week`. One that stands keeps its id (TA-057): its
 * lectures from today on that nobody has marked take the new kind, room and teacher, and one with a mark stays with
 * whoever took it. Answers the ids in the order asked.
 */
export async function putHours(tx: Tx, c: { schoolId: string; today: string; termStart: string }, week: Week, hours: readonly WeekHour[]): Promise<string[]> {
  const fresh = hours.filter((h) => !standingAt(week, h));
  const made = fresh.length ? await tx.offeringSlot.createManyAndReturn({ data: fresh.map((h) => ({ schoolId: c.schoolId, offeringId: h.offeringId, weekday: h.weekday, periodId: h.periodId, kind: h.kind, roomId: h.roomId, labBatchId: h.labBatchId, facultyMembershipId: h.facultyMembershipId })), select: { id: true, offeringId: true, weekday: true, periodId: true, labBatchId: true } }) : [];
  const ids: string[] = [];
  for (const h of hours) {
    const there = standingAt(week, h);
    if (!there) {
      const id = made.find((x) => x.offeringId === h.offeringId && slotKey(x) === slotKey(h) && x.labBatchId === h.labBatchId)!.id;
      stand(week, { ...h, id, teachersBeforeJson: null });
      ids.push(id);
      continue;
    }
    ids.push(there.id!);
    if (sameHour(there, h)) continue;
    const moved = there.facultyMembershipId !== h.facultyMembershipId;
    const history = moved ? before(there, c.today, c.termStart) : {};
    await tx.offeringSlot.update({ where: { id: there.id! }, data: { kind: h.kind, roomId: h.roomId, facultyMembershipId: h.facultyMembershipId, ...history } });
    const coming = { schoolId: c.schoolId, slotId: there.id!, dateKey: { gte: c.today }, cancelledAt: null, attendance: { none: {} } };
    await tx.lecture.updateMany({ where: coming, data: { kind: h.kind, roomId: h.roomId, ...(moved ? { facultyMembershipId: h.facultyMembershipId } : {}) } });
    const teacher = teacherOfHour(week, h);
    // Nobody covers a lecture that is now their own.
    if (moved && teacher) await tx.lecture.updateMany({ where: { ...coming, substituteMembershipId: teacher }, data: { substituteMembershipId: null } });
    Object.assign(there, h, { id: there.id }, history);
  }
  return ids;
}

/**
 * The hours of laboratory batches that go (stream-records.ts splitLabBatches), before their rows do. A batch's hour
 * becomes the whole division's, as before; but where another entry of the course stands at that hour the two would
 * then stand there together, so one of them is kept: a batch's that stays, else the first, given back to the course's
 * teacher. The others go with their lectures from today on that nobody has marked.
 */
export async function releaseBatchHours(tx: Tx, c: { schoolId: string; today: string }, batchIds: readonly string[]): Promise<{ removed: number }> {
  const going = await tx.offeringSlot.findMany({ where: { schoolId: c.schoolId, labBatchId: { in: [...batchIds] } }, select: { offeringId: true }, distinct: ["offeringId"], orderBy: { offeringId: "asc" } });
  if (!going.length) return { removed: 0 };
  const offeringIds = going.map((g) => g.offeringId);
  await tx.$queryRaw`SELECT "id" FROM "CourseOffering" WHERE "id" = ANY(${offeringIds}) ORDER BY "id" FOR UPDATE`;
  const slots = await tx.offeringSlot.findMany({ where: { offeringId: { in: offeringIds } }, select: { id: true, offeringId: true, weekday: true, periodId: true, labBatchId: true, facultyMembershipId: true, teachersBeforeJson: true, offering: { select: { term: { select: { startsOn: true } } } } }, orderBy: { id: "asc" } });
  const goes = (s: (typeof slots)[number]) => s.labBatchId !== null && batchIds.includes(s.labBatchId);
  const drop: string[] = [];
  const at = new Map<string, typeof slots>();
  for (const s of slots) at.set(`${s.offeringId}|${slotKey(s)}`, [...(at.get(`${s.offeringId}|${slotKey(s)}`) ?? []), s]);
  for (const entries of at.values()) {
    const leaving = entries.filter(goes);
    if (!leaving.length) continue;
    const [first, ...rest] = leaving;
    if (entries.length > leaving.length) drop.push(...leaving.map((s) => s.id));
    else {
      drop.push(...rest.map((s) => s.id));
      const mixed = rest.length > 0 && first!.facultyMembershipId !== null;
      await tx.offeringSlot.update({ where: { id: first!.id }, data: { labBatchId: null, ...(mixed ? { facultyMembershipId: null, ...before(first!, c.today, first!.offering.term.startsOn) } : {}) } });
      await tx.lecture.updateMany({ where: { schoolId: c.schoolId, slotId: first!.id, dateKey: { gte: c.today }, cancelledAt: null, attendance: { none: {} } }, data: { labBatchId: null, ...(mixed ? { facultyMembershipId: null } : {}) } });
    }
  }
  if (drop.length) {
    await tx.offeringSlot.deleteMany({ where: { id: { in: drop } } });
    await tx.lecture.deleteMany({ where: { schoolId: c.schoolId, slotId: { in: drop }, dateKey: { gte: c.today }, cancelledAt: null, attendance: { none: {} } } });
  }
  return { removed: drop.length };
}
