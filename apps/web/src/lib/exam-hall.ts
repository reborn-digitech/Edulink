import "server-only";
import { examBooksSchema, type ExamActionResult, type ExamBooks, type ExamHall, type ExamHallSave, type HallState } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { assertModuleOn } from "./modules";
import { audit } from "./audit";
import { notify } from "./notify";
import { dateKeyInZone, isoToDisplayDate, todayKey } from "./dates";
import { readJson, readJsonArray, writeJson } from "./json";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";
import { assertLogistics, cellOf, papersToSit, statusAtLeast } from "./exam-cell";
import { hallKey, hallSides } from "./exam-cell-rules";

/**
 * THE HALL'S OWN SHEET (24 December 2026): who sat and with which answer book, marked by an invigilator of that hall or
 * by the controller, then closed. A closed hall is corrected by the controller alone, who may open it again; once the
 * session's results are out nothing changes. Never a mark, and never why somebody was absent. Every write takes the
 * session's row first, as the seating does (exam-cell.ts buildSeating): no seat is made again under a mark.
 */

type Tx = typeof db;
const READERS: readonly Role[] = ["EXAM_CONTROLLER", "ADMIN", "PRINCIPAL"];
/** Whoever may be given a hall to watch: the list the controller chooses from. */
const STAFF: readonly Role[] = [...READERS, "FACULTY", "HOD"];

type Who = { schoolId: string; userId: string; membershipId: string; controller: boolean; reader: boolean; timeZone: string };
async function whoAsks(ctx: ActiveContext): Promise<Who> {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !STAFF.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "EXAMS");
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timezone: true } });
  return { schoolId: ctx.schoolId, userId: ctx.user.id, membershipId: ctx.membershipId, controller: ctx.role === "EXAM_CONTROLLER", reader: READERS.includes(ctx.role), timeZone: timezone };
}

/** The hall, for a reader of the cell or somebody who watches it now; to anybody else it is not there. */
async function hallOf(client: Tx, who: Who, examRoomId: string) {
  const room = await client.examRoom.findFirst({ where: { id: examRoomId, schoolId: who.schoolId }, include: { session: { select: { id: true, name: true, status: true } }, schedule: true, invigilation: { select: { staffMembershipId: true, staff: { select: { userId: true } } } } } });
  const watches = Boolean(room?.invigilation.some((i) => i.staffMembershipId === who.membershipId));
  if (!room || (!who.reader && !watches)) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  return { ...room, watches };
}
type Hall = Awaited<ReturnType<typeof hallOf>>;

const begun = (h: Hall) => statusAtLeast(h.session.status, "CONDUCT");
function stateOf(h: Hall, timeZone: string): HallState {
  if (statusAtLeast(h.session.status, "PUBLISHED")) return "LOCKED";
  if (!begun(h) || todayKey(timeZone) < dateKeyInZone(h.schedule.at, timeZone)) return "NOT_YET";
  return h.closedAt ? "CLOSED" : "OPEN";
}
const mayMark = (who: Who, h: Hall, state: HallState) => (state === "OPEN" && (who.controller || h.watches)) || (state === "CLOSED" && who.controller);

/** What a printed number may hold. */
const NUMBER = /^[A-Za-z0-9][A-Za-z0-9 /.-]*$/;
/** One number however its letters and spaces were typed. */
const plain = (number: string) => number.replace(/\s+/g, "").toUpperCase();
/** The seats of a session by the number of each answer book, and by that of each supplement: two series, each printed for itself. */
async function numbersIn(sessionId: string) {
  const rows = await db.seating.findMany({ where: { schedule: { sessionId }, answerBook: { not: null } }, select: { id: true, seatNo: true, answerBook: true, supplementsJson: true, room: { select: { name: true } }, schedule: { select: { courseCode: true } } }, orderBy: [{ scheduleId: "asc" }, { seatNo: "asc" }] });
  const seatsWith = new Map<string, { id: string; at: { courseCode: string; roomName: string; seatNo: number } }[]>();
  for (const r of rows) for (const k of numbersOf(r)) seatsWith.set(k, [...(seatsWith.get(k) ?? []), { id: r.id, at: { courseCode: r.schedule.courseCode, roomName: r.room.name, seatNo: r.seatNo } }]);
  return (seat: { id: string; answerBook: string | null; supplementsJson: string | null }) => numbersOf(seat).flatMap((k) => seatsWith.get(k) ?? []).find((x) => x.id !== seat.id)?.at ?? null;
}
const numbersOf = (s: { answerBook: string | null; supplementsJson: string | null }) => [...(s.answerBook ? [`book ${plain(s.answerBook)}`] : []), ...supplementsOf(s.supplementsJson).map((x) => `supplement ${plain(x)}`)];
export const supplementsOf = (raw: string | null): string[] => (raw ? readJsonArray<string>(raw) : []);

const counted = (seats: readonly { present: boolean | null; answerBook: string | null }[]) => ({
  present: seats.filter((x) => x.present === true).length,
  absent: seats.filter((x) => x.present === false).length,
  unmarked: seats.filter((x) => x.present === null).length,
  noBook: seats.filter((x) => x.present === true && !x.answerBook).length,
});

export async function hallView(ctx: ActiveContext, examRoomId: string): Promise<ExamHall> {
  const who = await whoAsks(ctx);
  const hall = await hallOf(db, who, examRoomId);
  const state = stateOf(hall, who.timeZone);
  const [seats, sameAs, closer] = await Promise.all([
    db.seating.findMany({ where: { examRoomId: hall.id }, orderBy: { seatNo: "asc" }, include: { student: { select: { user: { select: { name: true } } } }, form: { select: { ticket: { select: { number: true, universitySeatNo: true } } } } } }),
    numbersIn(hall.sessionId),
    hall.closedByUserId ? db.user.findUnique({ where: { id: hall.closedByUserId }, select: { name: true } }) : null,
  ]);
  return {
    examRoomId: hall.id,
    sessionId: hall.sessionId,
    scheduleId: hall.scheduleId,
    roomName: hall.name,
    sessionName: hall.session.name,
    courseCode: hall.schedule.courseCode,
    courseName: hall.schedule.courseName,
    at: hall.schedule.at.toISOString(),
    durationMin: hall.schedule.durationMin,
    timeZone: who.timeZone,
    state,
    canMark: mayMark(who, hall, state),
    canReopen: state === "CLOSED" && who.controller,
    closedAt: hall.closedAt?.toISOString() ?? null,
    closedBy: closer?.name ?? null,
    ...counted(seats),
    seats: seats.map((x) => ({ seatId: x.id, seatNo: x.seatNo, name: x.student.user.name, ticket: x.form.ticket?.universitySeatNo ?? x.form.ticket?.number ?? null, present: x.present, answerBook: x.answerBook, supplements: supplementsOf(x.supplementsJson), markedAt: x.markedAt?.toISOString() ?? null, sameBook: sameAs(x) })),
  };
}

const lockSession = (tx: Tx, sessionId: string) => tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${sessionId} FOR UPDATE`;

/** The seats that changed, saved; the hall closed, once every seat is marked; or a closed hall opened again. `count` is how many seats changed. */
export async function saveHall(ctx: ActiveContext, examRoomId: string, input: ExamHallSave): Promise<ExamActionResult> {
  const who = await whoAsks(ctx);
  const { sessionId } = await hallOf(db, who, examRoomId);
  const saved = await db.$tenantTransaction(
    async (raw) => {
      const tx = raw as Tx;
      await lockSession(tx, sessionId);
      // Read again under the lock: the duty may have gone to somebody else, or the hall been closed, a moment ago.
      const hall = await hallOf(tx, who, examRoomId);
      return input.act === "REOPEN" ? reopen(tx, who, hall, input.reason ?? "") : mark(tx, who, hall, input);
    },
    { timeout: 30_000 },
  );
  if (saved.tell) {
    const { hall, tell } = saved;
    await Promise.all([...new Set(tell)].map((userId) => notify({ userId, schoolId: who.schoolId, kind: "SYSTEM", titleKey: "examCell.notifyHallOpen", titleVars: { course: hall.schedule.courseCode, room: hall.name }, bodyKey: "examCell.notifyHallOpenBody", url: `/faculty/exams/halls/${hall.id}` })));
  }
  return { ok: true, id: examRoomId, count: saved.changed };
}

type Saved = { hall: Hall; changed: number; tell?: string[] };

async function mark(tx: Tx, who: Who, hall: Hall, input: ExamHallSave): Promise<Saved> {
  const state = stateOf(hall, who.timeZone);
  if (state === "LOCKED") throw new RuleRefusal("examCell.refuseSessionLocked", 409);
  if (state === "NOT_YET") throw begun(hall) ? new RuleRefusal("examCell.refuseHallNotYet", 409, { date: isoToDisplayDate(dateKeyInZone(hall.schedule.at, who.timeZone)) }) : new RuleRefusal("examCell.refuseHallNotBegun", 409);
  if (!who.controller && !hall.watches) throw new AccessError("access.wrongRoleForThisAction");
  const seats = await tx.seating.findMany({ where: { examRoomId: hall.id }, orderBy: { seatNo: "asc" } });
  const byId = new Map(seats.map((x) => [x.id, x]));
  const now = new Date();
  const next: { id: string; present: boolean | null; answerBook: string | null; supplementsJson: string | null }[] = [];
  const others: number[] = [];
  for (const m of input.marks) {
    const seat = byId.get(m.seatId);
    if (!seat) throw new RuleRefusal("examCell.refuseHallSeat", 409);
    if (m.present !== true && (m.answerBook || m.supplements.length > 0)) throw new RuleRefusal("examCell.refuseBookNotPresent", 422, { seat: seat.seatNo }, `book_${seat.id}`);
    if ([m.answerBook, ...m.supplements].some((x) => x && !NUMBER.test(x))) throw new RuleRefusal("examCell.refuseBookNumber", 422, { seat: seat.seatNo }, `book_${seat.id}`);
    if (m.supplements.length > 0 && !m.answerBook) throw new RuleRefusal("examCell.refuseSupplementAlone", 422, { seat: seat.seatNo }, `book_${seat.id}`);
    const wanted = { present: m.present, answerBook: m.answerBook, supplementsJson: m.supplements.length > 0 ? writeJson([...new Set(m.supplements)]) : null };
    if (seat.present === wanted.present && seat.answerBook === wanted.answerBook && seat.supplementsJson === wanted.supplementsJson) continue;
    if ((seat.markedAt?.toISOString() ?? null) !== m.seen) others.push(seat.seatNo);
    else next.push({ id: seat.id, ...wanted });
  }
  if (others.length > 0) throw new RuleRefusal("examCell.refuseHallOther", 409, { seats: others.join(", ") });
  const after = new Map<string, { present: boolean | null; answerBook: string | null }>([...seats, ...next].map((x) => [x.id, x]));
  const rest = input.restPresent ? seats.filter((x) => after.get(x.id)!.present === null).map((x) => x.id) : [];
  const changed = next.length + rest.length;
  if (hall.closedAt && !who.controller) {
    // The second press of the close that went through: nothing is left to do.
    if (changed === 0) return { hall, changed: 0 };
    throw new RuleRefusal("examCell.refuseHallClosed", 409);
  }
  for (const id of rest) after.set(id, { present: true, answerBook: null });
  const figures = counted([...after.values()]);
  if (input.act === "CLOSE" || hall.closedAt) {
    if (seats.length === 0) throw new RuleRefusal("examCell.refuseHallEmpty", 409);
    if (figures.unmarked > 0) throw new RuleRefusal("examCell.refuseHallUnmarked", 409, { count: figures.unmarked });
  }
  const stamp = { markedByUserId: who.userId, markedAt: now };
  for (const { id, ...data } of next) await tx.seating.update({ where: { id }, data: { ...data, ...stamp } });
  if (rest.length > 0) await tx.seating.updateMany({ where: { id: { in: rest } }, data: { present: true, ...stamp } });
  const line = { schoolId: who.schoolId, actorUserId: who.userId, targetType: "ExamRoom", targetId: hall.id };
  if (changed > 0) await audit({ ...line, action: "exam.hall.mark", meta: { seats: changed, ...figures, afterClosing: Boolean(hall.closedAt) } }, tx);
  if (input.act === "CLOSE" && !hall.closedAt) {
    await tx.examRoom.update({ where: { id: hall.id }, data: { closedAt: now, closedByUserId: who.userId } });
    await audit({ ...line, action: "exam.hall.close", meta: figures }, tx);
  }
  return { hall, changed };
}

/** The invigilators may mark again, and are told. The reason stands in the college's log alone. */
async function reopen(tx: Tx, who: Who, hall: Hall, reason: string): Promise<Saved> {
  if (!who.controller) throw new AccessError("access.wrongRoleForThisAction");
  assertLogistics(hall.session);
  if (!hall.closedAt) return { hall, changed: 0 };
  await tx.examRoom.update({ where: { id: hall.id }, data: { closedAt: null, closedByUserId: null } });
  await audit({ schoolId: who.schoolId, actorUserId: who.userId, action: "exam.hall.reopen", targetType: "ExamRoom", targetId: hall.id, meta: { reason } }, tx);
  return { hall, changed: 0, tell: hall.invigilation.map((i) => i.staff.userId).filter((id) => id !== who.userId) };
}

/**
 * One student given a seat where the paper's others are seated already: the next free seat on the paper's own side of a
 * hall. The seating is not built again once a hall is marked, and somebody may still have to sit.
 */
export async function seatOne(ctx: ActiveContext, scheduleId: string, input: { examRoomId: string; studentMembershipId: string }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const at = await db.examSchedule.findFirst({ where: { id: scheduleId, schoolId: cell.schoolId }, select: { sessionId: true } });
  if (!at) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  const { id, made } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockSession(tx, at.sessionId);
    assertLogistics(await tx.examSession.findUniqueOrThrow({ where: { id: at.sessionId }, select: { status: true } }));
    const papers = await tx.examSchedule.findMany({ where: { sessionId: at.sessionId }, orderBy: [{ at: "asc" }, { courseCode: "asc" }], include: { rooms: { include: { seats: { select: { seatNo: true } } } } } });
    const paper = papers.find((p) => p.id === scheduleId);
    const room = paper?.rooms.find((r) => r.id === input.examRoomId);
    if (!paper || !room) throw new RuleRefusal("examCell.refuseRoom", 422, undefined, "examRoomId");
    if (room.closedAt) throw new RuleRefusal("examCell.refuseHallClosed", 409);
    const form = await tx.examForm.findFirst({ where: { sessionId: at.sessionId, studentMembershipId: input.studentMembershipId, status: "APPROVED" }, select: { id: true, coursesJson: true } });
    if (!form || !papersToSit(form.coursesJson).some((c) => c.courseId === paper.courseId)) throw new RuleRefusal("examCell.refuseNotSitting", 422, undefined, "studentMembershipId");
    const had = await tx.seating.findUnique({ where: { scheduleId_formId: { scheduleId, formId: form.id } }, select: { id: true } });
    if (had) return { id: had.id, made: false };
    const seated = new Map(papers.flatMap((p) => p.rooms.filter((r) => r.seats.length > 0).map((r) => [hallKey(p.id, r.name), r.seats[0]!.seatNo % 2 === 1 ? 0 : 1] as const)));
    const side = hallSides(papers, seated).get(hallKey(paper.id, room.name)) ?? null;
    const taken = new Set(room.seats.map((x) => x.seatNo));
    let seatNo = side === 1 ? 2 : 1;
    while (taken.has(seatNo)) seatNo += 2;
    if (side === null || seatNo > room.capacity) throw new RuleRefusal("examCell.refuseHallFull", 409, undefined, "examRoomId");
    return { id: (await tx.seating.create({ data: { schoolId: cell.schoolId, scheduleId, examRoomId: room.id, seatNo, formId: form.id, studentMembershipId: input.studentMembershipId }, select: { id: true } })).id, made: true };
  });
  if (made) await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.seating.one", targetType: "Seating", targetId: id, meta: { scheduleId } });
  return { ok: true, id, count: null };
}

/** One paper's halls as marked and closed, and its blank answer books, for the seating page. */
export async function paperHalls(ctx: ActiveContext, scheduleId: string) {
  const cell = await cellOf(ctx, "read");
  const paper = await db.examSchedule.findFirst({ where: { id: scheduleId, schoolId: cell.schoolId }, select: { booksJson: true, session: { select: { status: true } }, rooms: { select: { id: true, closedAt: true, seats: { select: { present: true, answerBook: true, supplementsJson: true } } } } } });
  if (!paper) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  const seats = paper.rooms.flatMap((r) => r.seats);
  return {
    canWrite: cell.canWrite && !statusAtLeast(paper.session.status, "PUBLISHED"),
    timeZone: cell.timeZone,
    halls: new Map(paper.rooms.map((r) => [r.id, { closedAt: r.closedAt?.toISOString() ?? null, ...counted(r.seats) }])),
    books: booksOf(paper.booksJson),
    /** What the halls themselves say was given out. */
    numbered: seats.filter((x) => x.answerBook).length,
    supplements: seats.reduce((a, x) => a + supplementsOf(x.supplementsJson).length, 0),
  };
}
const booksOf = (raw: string | null): ExamBooks | null => {
  const read = examBooksSchema.safeParse(raw ? readJson(raw, null) : null);
  return read.success ? read.data : null;
};

/** The paper's blank answer books, by the controller. `seen` is when the figures on the page were written: another's figures are not written over unread. */
export async function saveBooks(ctx: ActiveContext, scheduleId: string, input: { received: number; used: number; spoilt: number; left: number }, seen: string | null): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const paper = await db.examSchedule.findFirst({ where: { id: scheduleId, schoolId: cell.schoolId }, select: { sessionId: true } });
  if (!paper) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockSession(tx, paper.sessionId);
    assertLogistics(await tx.examSession.findUniqueOrThrow({ where: { id: paper.sessionId }, select: { status: true } }));
    const had = booksOf((await tx.examSchedule.findUniqueOrThrow({ where: { id: scheduleId }, select: { booksJson: true } })).booksJson);
    const figures = { received: input.received, used: input.used, spoilt: input.spoilt, left: input.left };
    if (had && (Object.keys(figures) as (keyof typeof figures)[]).every((k) => had[k] === figures[k])) return;
    if ((had?.at ?? null) !== seen) throw new RuleRefusal("examCell.refuseBooksOther", 409);
    await tx.examSchedule.update({ where: { id: scheduleId }, data: { booksJson: writeJson({ ...figures, byUserId: cell.userId, at: new Date().toISOString() } satisfies ExamBooks) } });
    await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.books.save", targetType: "ExamSchedule", targetId: scheduleId, meta: figures }, tx);
  });
  return { ok: true, id: scheduleId, count: null };
}

/** What the halls say of one course's paper, by student: only of those marked there. */
export async function hallMarksOf(sessionId: string, courseId: string): Promise<Map<string, { present: boolean; answerBook: string | null }>> {
  const rows = await db.seating.findMany({ where: { schedule: { sessionId, courseId }, present: { not: null } }, select: { studentMembershipId: true, present: true, answerBook: true } });
  return new Map(rows.map((r) => [r.studentMembershipId, { present: r.present!, answerBook: r.answerBook }]));
}

/** Whether the hall has marked this seat: then it stands, whatever else changes. */
export const MARKED_SEAT = { OR: [{ present: { not: null } }, { answerBook: { not: null } }] };
/** Whoever may print a hall's papers: a reader of the cell, or somebody who watches that hall. */
export async function assertHallReader(ctx: ActiveContext, examRoomId: string): Promise<{ schoolId: string }> {
  const who = await whoAsks(ctx);
  await hallOf(db, who, examRoomId);
  return who;
}
