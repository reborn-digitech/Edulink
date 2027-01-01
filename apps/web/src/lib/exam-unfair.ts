import "server-only";
import { CASE_HOLDS, UNFAIR_OFFENCES, UNFAIR_WANTED, type ExamActionResult, type MalpracticeReported, type MyUnfairMeans, type MyUnfairWrite, type UnfairCase, type UnfairMember, type UnfairOffence, type UnfairStepKind, type UnfairWrite } from "@edulink/contracts";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { keptUntil } from "./cases/purge";
import { dateKeyInZone, isDateKey, isoToDisplayDate, todayKey } from "./dates";
import { readRetentionConfig } from "./env";
import { cellOf, papersToSit, sessionOf, type Cell } from "./exam-cell";
import { daysOfCase } from "./exam-cell-rules";
import { takeOwnUpload } from "./fresh-file";
import { accountsNow } from "./internal-corrections";
import { readJsonArray, writeJson } from "./json";
import { assertModuleOn } from "./modules";
import { notify } from "./notify";
import { RuleRefusal } from "./rule-refusal";
import { schoolZone } from "./school-zone";
import type { ActiveContext } from "./session";
import { readStoredFile } from "./storage";

/**
 * A CASE OF UNFAIR MEANS (24 December 2026): reported once, numbered, its steps dated (what was seized, the notice, the
 * student's reply, the hearing, the decision, an appeal and its result), and decided by somebody other than whoever
 * reported it. The controller and the principal read and write it; the student reads their own from the day a notice
 * or a hearing stands, with nobody named. A wrong step is struck out with its reason; a decision never is: a new one
 * takes its place, as the results may stand on it. `Malpractice.decision` is the one that counts, and is written with its
 * step. Every write holds the session's row first, as the results do. After its years purge.ts empties the words.
 */

type Tx = typeof db;
const done = (id: string): ExamActionResult => ({ ok: true, id, count: null });
const noCase = () => new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
const lockSession = (tx: Tx, sessionId: string) => tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${sessionId} FOR UPDATE`;
export const casePage = (id: string) => `/exam-cell/unfair-means/${id}`;

/** The exam controller and the principal. The office reads the exam cell's other pages and not these words. */
async function deskOf(ctx: ActiveContext): Promise<Cell> {
  const cell = await cellOf(ctx, "read");
  if (cell.role === "ADMIN") throw new AccessError("access.wrongRoleForThisAction");
  return cell;
}

/** The accounts that may decide a case: every controller and the principal but whoever reported it, under any account of theirs. */
async function deciders(client: Tx, schoolId: string, reportedByUserId: string): Promise<string[]> {
  const desk = await client.membership.findMany({ where: { schoolId, role: { in: ["EXAM_CONTROLLER", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null, user: { disabledAt: null } }, distinct: ["userId"], select: { userId: true } });
  const now = await accountsNow(client, [reportedByUserId, ...desk.map((d) => d.userId)]);
  return desk.map((d) => d.userId).filter((id) => now(id) !== now(reportedByUserId));
}

/** A new case that nobody but its reporter could decide: the office is asked to name somebody, and is told of no student. */
export async function askForDecider(schoolId: string, reportedByUserId: string): Promise<boolean> {
  if ((await deciders(db, schoolId, reportedByUserId)).length > 0) return false;
  const office = await db.membership.findMany({ where: { schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null }, distinct: ["userId"], select: { userId: true } });
  await Promise.all(office.map((o) => notify({ userId: o.userId, schoolId, kind: "SYSTEM", titleKey: "examCell.notifyUnfairNobody", bodyKey: "examCell.notifyUnfairNobodyBody", url: "/admin/people" }).catch(() => undefined)));
  return true;
}

/** The case's number, given once: the year it was reported in and the next of that year. A case from before there were numbers gets its own when it is next opened. */
async function numbered(tx: Tx, of: { id: string; schoolId: string; createdAt: Date }, timeZone: string): Promise<string> {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`unfair-number:${of.schoolId}`}))`;
  const now = await tx.malpractice.findFirstOrThrow({ where: { id: of.id, schoolId: of.schoolId }, select: { number: true } });
  if (now.number) return now.number;
  const year = `UM/${dateKeyInZone(of.createdAt, timeZone).slice(0, 4)}/`;
  const last = (await tx.malpractice.findMany({ where: { schoolId: of.schoolId, number: { startsWith: year } }, select: { number: true } })).reduce((a, r) => Math.max(a, Number(r.number!.slice(year.length)) || 0), 0);
  const number = `${year}${String(last + 1).padStart(3, "0")}`;
  await tx.malpractice.update({ where: { id: of.id }, data: { number } });
  return number;
}

/* ----------------------------------------------------------- the report */

type NewCase = { sessionId: string; scheduleId: string; studentMembershipId: string; note: string; offenceCode?: string; squadVisitId?: string; reportedByUserId: string };
/** The case that stands undecided for a student's paper. While there is one, no second is made. */
const standing = (tx: Tx, schoolId: string, of: { scheduleId: string; studentMembershipId: string }) =>
  tx.malpractice.findFirst({ where: { schoolId, scheduleId: of.scheduleId, studentMembershipId: of.studentMembershipId, decision: null }, select: { id: true, schoolId: true, createdAt: true, note: true, reportedByUserId: true } });
/** A case for a student who sits the paper, under the session's lock its caller holds, once `standing` found none. */
async function openCase(tx: Tx, at: { schoolId: string; timeZone: string }, c: NewCase): Promise<{ id: string; number: string }> {
  const row = await tx.malpractice.create({ data: { schoolId: at.schoolId, sessionId: c.sessionId, scheduleId: c.scheduleId, studentMembershipId: c.studentMembershipId, note: c.note, offenceCode: c.offenceCode ?? null, squadVisitId: c.squadVisitId ?? null, reportedByUserId: c.reportedByUserId, createdAt: new Date() }, select: { id: true, schoolId: true, createdAt: true } });
  return { id: row.id, number: await numbered(tx, row, at.timeZone) };
}

export async function reportMalpractice(ctx: ActiveContext, sessionId: string, input: { scheduleId: string; studentMembershipId: string; note: string; offenceCode?: UnfairOffence; squadVisitId?: string }): Promise<MalpracticeReported> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  const schedule = await db.examSchedule.findFirst({ where: { id: input.scheduleId, sessionId: s.id }, select: { id: true, courseId: true } });
  if (!schedule) throw new RuleRefusal("examCell.refuseSchedule", 422, undefined, "scheduleId");
  const row = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    // The lock an order taken back holds (takeLatePaperBack): no case comes to stand for a paper that is leaving the form.
    await lockSession(tx, s.id);
    const form = await tx.examForm.findFirst({ where: { sessionId: s.id, studentMembershipId: input.studentMembershipId }, select: { coursesJson: true } });
    if (!form || !papersToSit(form.coursesJson).some((c) => c.courseId === schedule.courseId)) throw new RuleRefusal("examCell.refuseNotSitting", 422, undefined, "studentMembershipId");
    const visit = input.squadVisitId ? await visitWords(tx, cell.schoolId, schedule.id, input.squadVisitId) : null;
    const from = visit ? { note: visit.note, reportedByUserId: visit.byUserId } : { note: input.note, reportedByUserId: cell.userId };
    // The same press twice is one case, and so is a visit's for one student, also where the case was reported by hand.
    const mine = visit && ((await byHand(tx, cell.schoolId, [visit])).get(visit.id)?.find((m) => m.studentMembershipId === input.studentMembershipId) ?? (await tx.malpractice.findFirst({ where: { schoolId: cell.schoolId, scheduleId: schedule.id, studentMembershipId: input.studentMembershipId, OR: [{ squadVisitId: visit.id }, { steps: { some: { ...wordsAt(visit), struckAt: null } } }] }, select: { id: true } })));
    if (mine) return { id: mine.id, number: null };
    const open = await standing(tx, cell.schoolId, { scheduleId: schedule.id, studentMembershipId: input.studentMembershipId });
    if (open && visit) {
      await enterVisit(tx, cell, open, visit);
      return { id: open.id, number: null };
    }
    if (open) {
      const now = await accountsNow(tx, [open.reportedByUserId]);
      if (open.note === input.note && now(open.reportedByUserId) === cell.userId) return { id: open.id, number: null };
      throw new RuleRefusal("examCell.refuseUnfairTwice", 409, undefined, "studentMembershipId");
    }
    const made = await openCase(tx, cell, { sessionId: s.id, scheduleId: schedule.id, studentMembershipId: input.studentMembershipId, offenceCode: input.offenceCode, squadVisitId: input.squadVisitId, ...from });
    await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.malpractice.report", targetType: "Malpractice", targetId: made.id, meta: { scheduleId: schedule.id } }, tx);
    return made;
  });
  // Whoever may decide it, which the reporter may not. Of a squad's case the controller has this page open.
  if (row.number && !input.squadVisitId) await tellDesk(cell.schoolId, cell.userId, "examCell.notifyUnfairWaits", { id: row.id, number: row.number });
  const { reportedByUserId } = await db.malpractice.findUniqueOrThrow({ where: { id: row.id }, select: { reportedByUserId: true } });
  // The office is asked when the case is made; a second press reads the same answer.
  const nobody = row.number ? await askForDecider(cell.schoolId, reportedByUserId) : (await deciders(db, cell.schoolId, reportedByUserId)).length === 0;
  return { ...done(row.id), ...(nobody ? { nobodyDecides: true } : {}) };
}

/** A flying squad's visit as a case reads it: its words, whose they are, and when. */
type Visit = { id: string; scheduleId: string; examRoomId: string | null; at: Date; note: string; byUserId: string };
/**
 * The step that holds a visit's words on a case that was open already. Nothing on the visit names that case, so the step
 * is written at the visit's own moment and found again by it.
 */
const wordsAt = (v: { at: Date; scheduleId: string }) => ({ kind: "OTHER", createdAt: v.at, malpractice: { scheduleId: v.scheduleId } });

/** What the squad found, in its member's words, and that member as whoever reported it. */
async function visitWords(tx: Tx, schoolId: string, scheduleId: string, visitId: string): Promise<Visit> {
  const visit = await tx.examSquadVisit.findFirst({ where: { id: visitId, schoolId, scheduleId, flagged: true }, select: { id: true, scheduleId: true, examRoomId: true, at: true, note: true, byMembershipId: true } });
  const by = visit && (await tx.membership.findFirst({ where: { id: visit.byMembershipId, schoolId }, select: { userId: true } }));
  const entered = visit && !visit.note ? await tx.malpracticeStep.findMany({ where: { schoolId, ...wordsAt(visit) }, select: { text: true, struckAt: true } }) : [];
  // Words that were taken back as wrong open no case, also from a page drawn before.
  if (entered.length > 0 && entered.every((s) => s.struckAt)) throw new RuleRefusal("examCell.refuseVisitTakenBack", 409);
  const note = visit && (visit.note || entered.find((s) => !s.struckAt)?.text);
  // A visit whose words are gone after its years opens nothing more.
  if (!visit || !note || !by) throw noCase();
  return { ...visit, note, byUserId: by.userId };
}

/**
 * A visit's words entered on a case that is open already, as the exam cell's own step in the squad member's name. A visit
 * that opened no case of its own then keeps no words: they are the case's, for whoever reads it, and go with it.
 */
async function enterVisit(tx: Tx, of: { schoolId: string; userId: string; timeZone: string }, open: { id: string; schoolId: string; createdAt: Date }, visit: Visit): Promise<{ id: string; number: string }> {
  await writeStep(tx, open, { kind: "OTHER", onDay: dateKeyInZone(visit.at, of.timeZone), text: visit.note, byUserId: visit.byUserId, at: visit.at });
  if ((await tx.malpractice.count({ where: { squadVisitId: visit.id } })) === 0) await tx.examSquadVisit.update({ where: { id: visit.id }, data: { note: "" }, select: { id: true } });
  await audit({ schoolId: of.schoolId, actorUserId: of.userId, action: "exam.malpractice.step", targetType: "Malpractice", targetId: open.id, meta: { kind: "OTHER" } }, tx);
  return { id: open.id, number: await numbered(tx, open, of.timeZone) };
}

type VisitAt = { id: string; at: Date; scheduleId: string; examRoomId: string | null; note: string; /** Those it opened itself. */ cases?: number };
const plainWords = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim()} `;
/**
 * A CASE REPORTED BY HAND FROM WHAT A VISIT FOUND. Until 24 December 2026 a visit could not open a case, so the controller
 * typed one and nothing on it names the visit. It is known by what both say: the same paper, a student of the visit's hall,
 * reported after the visit, and the student named in its words, by name or by the number on the hall ticket.
 */
async function byHand(client: Tx, schoolId: string, visits: readonly VisitAt[]): Promise<Map<string, { id: string; number: string | null; studentMembershipId: string }[]>> {
  const asked = visits.filter((v) => v.note && v.examRoomId && !v.cases);
  if (asked.length === 0) return new Map();
  const cases = await client.malpractice.findMany({ where: { schoolId, scheduleId: { in: asked.map((v) => v.scheduleId) }, squadVisitId: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, number: true, scheduleId: true, sessionId: true, studentMembershipId: true, createdAt: true, student: { select: { user: { select: { name: true, preferredName: true } } } } } });
  if (cases.length === 0) return new Map();
  const students = { in: cases.map((m) => m.studentMembershipId) };
  const [seats, tickets] = await Promise.all([
    client.seating.findMany({ where: { examRoomId: { in: asked.map((v) => v.examRoomId!) }, studentMembershipId: students }, select: { examRoomId: true, studentMembershipId: true } }),
    client.hallTicket.findMany({ where: { sessionId: { in: cases.map((m) => m.sessionId) }, studentMembershipId: students }, select: { sessionId: true, studentMembershipId: true, number: true, universitySeatNo: true } }),
  ]);
  const saysWho = (words: string, m: (typeof cases)[number]) => {
    const ticket = tickets.find((k) => k.sessionId === m.sessionId && k.studentMembershipId === m.studentMembershipId);
    return [m.student.user.name, m.student.user.preferredName, ticket?.number, ticket?.universitySeatNo].some((x) => x && plainWords(x).trim() && words.includes(plainWords(x)));
  };
  return new Map(asked.map((v): [string, typeof cases] => [v.id, cases.filter((m) => m.scheduleId === v.scheduleId && m.createdAt >= v.at && seats.some((s) => s.examRoomId === v.examRoomId && s.studentMembershipId === m.studentMembershipId) && saysWho(plainWords(v.note), m))]).filter(([, found]) => found.length > 0));
}

/**
 * What became of each visit's words, for the squad's desk. `on`: the cases, open before the visit or reported by hand after
 * it, that they stand on, by number. `back`: they were struck off as wrong, with the reason, and stand nowhere. Struck off
 * because it was another student the visit has its words again (writeUnfair), and is offered as one that named nobody.
 */
export async function visitsOnCases(schoolId: string, visits: readonly VisitAt[]): Promise<{ on: Map<string, string[]>; back: Map<string, string> }> {
  if (visits.length === 0) return { on: new Map(), back: new Map() };
  const [steps, hand] = await Promise.all([
    db.malpracticeStep.findMany({ where: { schoolId, kind: "OTHER", createdAt: { in: visits.map((v) => v.at) }, malpractice: { scheduleId: { in: visits.map((v) => v.scheduleId) } } }, orderBy: [{ struckAt: "desc" }, { id: "asc" }], select: { createdAt: true, struckAt: true, struckReason: true, malpractice: { select: { scheduleId: true, number: true } } } }),
    byHand(db, schoolId, visits),
  ]);
  const [on, back] = [new Map<string, string[]>(), new Map<string, string>()];
  for (const v of visits) {
    const all = steps.filter((s) => s.createdAt.getTime() === v.at.getTime() && s.malpractice.scheduleId === v.scheduleId);
    const stand = [...all.filter((s) => !s.struckAt).map((s) => s.malpractice), ...(hand.get(v.id) ?? [])];
    if (stand.length > 0) on.set(v.id, stand.flatMap((m) => m.number ?? []).sort());
    else if (!v.note && all.length > 0) back.set(v.id, all[0]!.struckReason ?? "");
  }
  return { on, back };
}

/** How long after a visit the same words on the same students are that visit sent again, and not a second one to the hall. */
const SENT_AGAIN_MS = 15 * 60_000;
/** The visit that this one repeats: the same member, hall, words and students on the one paper, within minutes. A slow or repeated press is one visit. Holds the session's row, as the cases are opened under it. */
export async function visitBefore(tx: Tx, of: { schoolId: string; sessionId: string; scheduleId: string; examRoomId: string | null; byMembershipId: string; members: string; note: string; at: Date }, students: readonly string[]): Promise<string | null> {
  await lockSession(tx, of.sessionId);
  const named = new Set(students);
  const { schoolId, scheduleId, examRoomId, byMembershipId, members, note } = of;
  for (const v of await tx.examSquadVisit.findMany({ where: { schoolId, scheduleId, examRoomId, byMembershipId, members, flagged: true, note: { in: [note, ""] }, at: { gt: new Date(of.at.getTime() - SENT_AGAIN_MS) } }, select: { id: true, at: true, scheduleId: true, note: true, cases: { select: { studentMembershipId: true } } } })) {
    const entered = await tx.malpracticeStep.findMany({ where: { schoolId, ...wordsAt(v) }, select: { text: true, malpractice: { select: { studentMembershipId: true } } } });
    const on = new Set([...v.cases, ...entered.map((s) => s.malpractice)].map((m) => m.studentMembershipId));
    if ((v.note || entered[0]?.text) === note && on.size === named.size && [...named].every((id) => on.has(id))) return v.id;
  }
  return null;
}

/** The cases of a visit that names who it was found on (duty-desks.ts writes the visit in the same transaction): each a student of that hall's seats. A student with a case not yet decided for the paper keeps that one, and the visit's words are entered on it. */
export async function casesOfVisit(tx: Tx, of: { schoolId: string; userId: string; timeZone: string; sessionId: string; scheduleId: string; examRoomId: string | null; visitId: string; at: Date; note: string }, students: readonly string[]): Promise<{ made: { id: string; number: string }[]; entered: { id: string; number: string }[] }> {
  const named = [...new Set(students)];
  const made: { id: string; number: string }[] = [];
  const entered: typeof made = [];
  if (named.length === 0) return { made, entered };
  await lockSession(tx, of.sessionId);
  const seated = await tx.seating.count({ where: { scheduleId: of.scheduleId, examRoomId: of.examRoomId ?? "", studentMembershipId: { in: named } } });
  if (seated !== named.length) throw new RuleRefusal("duties.examSquad.refuseNotInHall", 422, undefined, "studentMembershipIds");
  const waits: NonNullable<Awaited<ReturnType<typeof standing>>>[] = [];
  for (const studentMembershipId of named) {
    const open = await standing(tx, of.schoolId, { scheduleId: of.scheduleId, studentMembershipId });
    if (open) {
      waits.push(open);
      continue;
    }
    const c = await openCase(tx, of, { sessionId: of.sessionId, scheduleId: of.scheduleId, studentMembershipId, note: of.note, squadVisitId: of.visitId, reportedByUserId: of.userId });
    made.push(c);
    await audit({ schoolId: of.schoolId, actorUserId: of.userId, action: "exam.malpractice.report", targetType: "Malpractice", targetId: c.id, meta: { scheduleId: of.scheduleId } }, tx);
  }
  // After the new cases, as the visit keeps its words where it opened one.
  for (const open of waits) entered.push(await enterVisit(tx, of, open, { id: of.visitId, scheduleId: of.scheduleId, examRoomId: of.examRoomId, at: of.at, note: of.note, byUserId: of.userId }));
  return { made, entered };
}

/* ------------------------------------------------------- one case, read */

const CASE = {
  schedule: { select: { courseId: true, courseCode: true, courseName: true, at: true } },
  session: { select: { id: true, name: true } },
  student: { select: { userId: true, user: { select: { name: true } } } },
  steps: { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] },
};
type Row = Prisma.MalpracticeGetPayload<{ include: typeof CASE }>;
/** The rows with every account in them as it stands now. A joined account keeps its id on what it wrote, so whose a step, a report or a decision is can be compared after this and not before. */
async function asTheyStand(client: Tx, rows: Row[]): Promise<Row[]> {
  const now = await accountsNow(client, rows.flatMap((m) => [m.student.userId, m.reportedByUserId, m.decidedByUserId ?? "", ...m.steps.flatMap((s) => [s.byUserId, s.struckByUserId ?? ""])]));
  return rows.map((m) => ({ ...m, reportedByUserId: now(m.reportedByUserId), decidedByUserId: m.decidedByUserId && now(m.decidedByUserId), student: { ...m.student, userId: now(m.student.userId) }, steps: m.steps.map((s) => ({ ...s, byUserId: now(s.byUserId), struckByUserId: s.struckByUserId && now(s.struckByUserId) })) }));
}
async function load(client: Tx, schoolId: string, id: string): Promise<Row | null> {
  const m = await client.malpractice.findFirst({ where: { id, schoolId }, include: CASE });
  return m && (await asTheyStand(client, [m]))[0]!;
}

const DECIDED: readonly string[] = ["DECISION", "APPEAL_DECISION"];
/** What stands of the way to a decision, the newest last. */
const turns = (m: Pick<Row, "steps">) => m.steps.filter((s) => !s.struckAt && (s.kind === "APPEAL" || DECIDED.includes(s.kind)));
const appealOpen = (m: Pick<Row, "steps" | "decision">) => m.decision !== null && turns(m).at(-1)?.kind === "APPEAL";
/** The words are gone after the years a case is kept (cases/purge.ts). */
const emptied = (m: Pick<Row, "note">) => m.note === "";
const today = (cell: Pick<Cell, "timeZone">) => todayKey(cell.timeZone);
/** A step the exam cell may strike out: not a decision, not the student's own words, and none that a decision was taken on. */
const mayStrike = (m: Row, s: Row["steps"][number]) => !s.struckAt && !DECIDED.includes(s.kind) && s.byUserId !== m.student.userId && (!m.decidedAt || s.createdAt > m.decidedAt);
/** Whether the case has been put to the student. Once they have answered it stays theirs to read, though the notice is struck out after. */
const noticeStands = (m: Pick<Row, "steps" | "student">) => m.steps.some((s) => !s.struckAt && (s.kind === "NOTICE" || s.kind === "HEARING" || s.byUserId === m.student.userId));

export async function unfairCase(ctx: ActiveContext, id: string): Promise<UnfairCase> {
  const cell = await deskOf(ctx);
  const m = await load(db, cell.schoolId, id);
  if (!m) throw noCase();
  const number = m.number ?? (await db.$tenantTransaction((tx) => numbered(tx as Tx, m, cell.timeZone)));
  const reporter = m.reportedByUserId === cell.userId;
  const [writers, seat, ticket, run, others, visits] = await Promise.all([
    db.user.findMany({ where: { id: { in: [...new Set([m.reportedByUserId, ...m.steps.flatMap((s) => [s.byUserId, s.struckByUserId ?? ""])])] } }, select: { id: true, name: true } }),
    db.seating.findFirst({ where: { scheduleId: m.scheduleId, studentMembershipId: m.studentMembershipId }, select: { seatNo: true, room: { select: { name: true } } } }),
    db.hallTicket.findFirst({ where: { sessionId: m.sessionId, studentMembershipId: m.studentMembershipId }, select: { number: true, universitySeatNo: true } }),
    m.decidedAt ? db.resultRun.findFirst({ where: { sessionId: m.sessionId, status: "PUBLISHED" }, orderBy: { number: "desc" }, select: { computedAt: true } }) : null,
    reporter ? deciders(db, cell.schoolId, m.reportedByUserId) : null,
    db.examSquadVisit.findMany({ where: { schoolId: cell.schoolId, scheduleId: m.scheduleId, flagged: true, at: { in: m.steps.filter((s) => s.kind === "OTHER").map((s) => s.createdAt) } }, select: { at: true } }),
  ]);
  const nameOf = new Map(writers.map((u) => [u.id, u.name]));
  const gone = emptied(m);
  return {
    id: m.id,
    number,
    offenceCode: m.offenceCode,
    sessionId: m.session.id,
    sessionName: m.session.name,
    courseCode: m.schedule.courseCode,
    courseName: m.schedule.courseName,
    paperAt: m.schedule.at.toISOString(),
    timeZone: cell.timeZone,
    studentName: m.student.user.name,
    // The number on the ticket and on the hall's list: the university's where it gave one.
    hallTicket: ticket?.universitySeatNo ?? ticket?.number ?? null,
    hall: seat ? { name: seat.room.name, seatNo: seat.seatNo } : null,
    note: m.note,
    emptied: gone,
    reportedOn: dateKeyInZone(m.createdAt, cell.timeZone),
    reportedBy: nameOf.get(m.reportedByUserId) ?? "—",
    bySquad: m.squadVisitId !== null,
    days: daysOfCase(m, cell.timeZone),
    decision: (m.decision as UnfairCase["decision"]) ?? null,
    decidedOn: turns(m).filter((s) => DECIDED.includes(s.kind)).at(-1)?.onDay ?? (m.decidedAt ? dateKeyInZone(m.decidedAt, cell.timeZone) : null),
    appealOpen: appealOpen(m),
    missing: UNFAIR_WANTED.filter((k) => !m.steps.some((s) => s.kind === k && !s.struckAt)),
    resultsBefore: Boolean(run && m.decidedAt && run.computedAt < m.decidedAt),
    hold: CASE_HOLDS.find((h) => h === m.holdCode) ?? null,
    keptUntil: m.decidedAt && !gone ? keptUntil(m.decidedAt, readRetentionConfig().config.caseYears, cell.timeZone) : null,
    mayDecide: !gone && !reporter,
    nobodyDecides: others !== null && others.length === 0,
    mayWrite: !gone,
    mayFixReport: !gone && !m.decision && !noticeStands(m),
    mayFixNote: !gone && !m.decision && !noticeStands(m) && reporter,
    steps: [
      // Decided before there were steps: its words stand on the case.
      ...(m.decision && m.decisionNote && m.decidedAt && !m.steps.some((s) => s.kind === "DECISION") ? [{ id: m.id, kind: "DECISION" as const, onDay: dateKeyInZone(m.decidedAt, cell.timeZone), text: m.decisionNote, decision: m.decision as UnfairCase["decision"], members: [], hasFile: false, by: "—", enteredAt: m.decidedAt.toISOString(), struck: null, mayStrike: false }] : []),
      ...m.steps.map((s) => ({
        id: s.id,
        kind: s.kind as UnfairStepKind,
        onDay: s.onDay,
        text: s.text || (s.kind === "DECISION" ? (m.decisionNote ?? "") : ""),
        decision: (s.decision as UnfairCase["decision"]) ?? null,
        members: readJsonArray<UnfairMember>(s.membersJson).map((p) => ({ name: p.name, role: p.role })),
        hasFile: s.fileId !== null,
        by: nameOf.get(s.byUserId) ?? "—",
        enteredAt: s.createdAt.toISOString(),
        struck: s.struckAt ? { at: s.struckAt.toISOString(), by: nameOf.get(s.struckByUserId ?? "") ?? "—", reason: s.struckReason ?? "" } : null,
        mayStrike: !gone && mayStrike(m, s),
        ...(s.kind === "OTHER" && visits.some((v) => v.at.getTime() === s.createdAt.getTime()) ? { fromVisit: true } : {}),
      })),
    ],
  };
}

/* ------------------------------------------------------ one case, written */

/** The case read again under the session's lock, so that of two people at once the second sees what the first wrote. */
async function held(tx: Tx, schoolId: string, id: string): Promise<Row> {
  const of = await tx.malpractice.findFirst({ where: { id, schoolId }, select: { sessionId: true } });
  if (!of) throw noCase();
  await lockSession(tx, of.sessionId);
  const m = await load(tx, schoolId, id);
  if (!m) throw noCase();
  if (emptied(m)) throw new RuleRefusal("examCell.refuseUnfairEmptied", 409);
  return m;
}

/** The day something happened: from the paper's day, or an earlier report, to today; a hearing may be set for a day to come. */
function assertDay(m: Row, onDay: string, kind: string, cell: Pick<Cell, "timeZone">): void {
  const first = [dateKeyInZone(m.schedule.at, cell.timeZone), dateKeyInZone(m.createdAt, cell.timeZone)].sort()[0]!;
  if (!isDateKey(onDay) || onDay < first) throw new RuleRefusal("examCell.refuseUnfairDay", 422, { date: isoToDisplayDate(first) }, "onDay");
  if (onDay > today(cell) && kind !== "HEARING") throw new RuleRefusal("examCell.refuseUnfairDayToCome", 422, undefined, "onDay");
}

type NewStep = { kind: UnfairStepKind; onDay: string; text: string; decision?: string; members?: readonly UnfairMember[]; fileId?: string | null; byUserId: string; at?: Date };
const writeStep = (tx: Tx, m: Pick<Row, "id" | "schoolId">, s: NewStep) =>
  tx.malpracticeStep.create({ data: { schoolId: m.schoolId, malpracticeId: m.id, kind: s.kind, onDay: s.onDay, text: s.text, decision: s.decision ?? null, membersJson: writeJson([...(s.members ?? [])]), fileId: s.fileId ?? null, byUserId: s.byUserId, createdAt: s.at ?? new Date() }, select: { id: true } });

export async function writeUnfair(ctx: ActiveContext, id: string, input: UnfairWrite): Promise<ExamActionResult> {
  const cell = await deskOf(ctx);
  const tell = await db.$tenantTransaction(async (raw): Promise<{ m: Row; tell: Told } | null> => {
    const tx = raw as Tx;
    const m = await held(tx, cell.schoolId, id);
    const line = (action: string, meta: Record<string, string>) => audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action, targetType: "Malpractice", targetId: m.id, meta }, tx);
    if (input.act === "HOLD") {
      const hold = input.hold ?? null;
      if (m.holdCode !== hold) {
        await tx.malpractice.update({ where: { id: m.id }, data: { holdCode: hold } });
        await line("exam.malpractice.hold", { hold: hold ?? "NONE" });
      }
      return null;
    }
    if (input.act === "REPORT") {
      const offenceCode = input.offenceCode ? UNFAIR_OFFENCES.find((o) => o === input.offenceCode) : null;
      if (offenceCode === undefined) throw new RuleRefusal("refusal.required", 422, undefined, "offenceCode");
      const note = input.note === undefined ? m.note : input.note;
      if (offenceCode === m.offenceCode && note === m.note) return null;
      if (m.decision || noticeStands(m)) throw new RuleRefusal("examCell.refuseUnfairReport", 409);
      if (note !== m.note && m.reportedByUserId !== cell.userId) throw new RuleRefusal("examCell.refuseUnfairNote", 409, undefined, "note");
      if (note.length < 5) throw new RuleRefusal("refusal.required", 422, undefined, "note");
      await tx.malpractice.update({ where: { id: m.id }, data: { offenceCode, note } });
      await line("exam.malpractice.correct", {});
      return null;
    }
    if (input.act === "STRIKE") {
      const s = m.steps.find((x) => x.id === input.stepId);
      if (!s) throw noCase();
      if (s.struckAt) return null;
      if (!mayStrike(m, s)) throw new RuleRefusal(DECIDED.includes(s.kind) ? "examCell.refuseStrikeDecision" : s.byUserId === m.student.userId ? "examCell.refuseStrikeStudent" : "examCell.refuseStrikeDecided", 409);
      await tx.malpracticeStep.update({ where: { id: s.id }, data: { struckAt: new Date(), struckByUserId: cell.userId, struckReason: input.reason } });
      await line("exam.malpractice.strike", { kind: s.kind });
      // A visit's words that were right and stood on the wrong student's case are the visit's again: a case may be opened from it.
      if (input.otherStudent && s.kind === "OTHER") await tx.examSquadVisit.updateMany({ where: { schoolId: cell.schoolId, scheduleId: m.scheduleId, at: s.createdAt, flagged: true, note: "" }, data: { note: s.text } });
      if (s.kind === "NOTICE") return { m, tell: isTold({ ...m, steps: m.steps.map((x) => (x.id === s.id ? { ...x, struckAt: new Date() } : x)) }) ? "NOTICE_OFF" : "NOTICE_GONE" };
      // One whose day is past is held or missed already: nobody is told not to come for it.
      return s.kind === "HEARING" ? { m, tell: s.onDay >= today(cell) ? "HEARING_OFF" : "HEARING_GONE" } : null;
    }
    const kind = input.kind!;
    const onDay = input.onDay!;
    // Before the refusals: a slow or repeated press is one step, whatever it has made of the case since.
    if (m.steps.some((s) => !s.struckAt && s.kind === kind && s.onDay === onDay && s.text === input.text && s.byUserId === cell.userId && (!input.fileId || s.fileId === input.fileId))) return null;
    assertDay(m, onDay, kind, cell);
    if (kind === "APPEAL" && !m.decision) throw new RuleRefusal("examCell.refuseAppealEarly", 409, undefined, "kind");
    if (kind === "APPEAL" && appealOpen(m)) throw new RuleRefusal("examCell.refuseAppealRunning", 409, undefined, "kind");
    const fileId = input.fileId ? await takeOwnUpload(cell, input.fileId, null, tx) : null;
    await writeStep(tx, m, { kind, onDay, text: input.text, members: kind === "HEARING" ? input.members : [], fileId, byUserId: cell.userId });
    await line("exam.malpractice.step", { kind });
    return kind === "NOTICE" || kind === "HEARING" ? { m, tell: "WRITTEN" } : null;
  });
  if (tell) await tellStudent(tell.m, tell.tell);
  return done(id);
}

/**
 * The decision, by anybody of the desk but whoever reported the case. CANCEL_PAPER fails that course in the run;
 * CANCEL_SESSION every course of the session. Decided once: another takes its place only where it is asked for (`again`),
 * or on an appeal that is running (`onAppeal`). The results worked out before it no longer publish, and published ones
 * are put right by a corrected run (exam-cell-marks.ts reads decidedAt).
 */
export async function decideMalpractice(ctx: ActiveContext, malpracticeId: string, input: { decision: string; note: string; onDay?: string; fileId?: string | null; again?: boolean; onAppeal?: boolean }): Promise<ExamActionResult> {
  const cell = await deskOf(ctx);
  const tell = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const m = await held(tx, cell.schoolId, malpracticeId);
    if (m.reportedByUserId === cell.userId) throw new RuleRefusal((await deciders(tx, cell.schoolId, m.reportedByUserId)).length > 0 ? "examCell.refuseUnfairOwn" : "examCell.refuseUnfairNobody", 409);
    const open = appealOpen(m);
    const last = turns(m).at(-1);
    // Pressed twice: the decision just taken stands, and nobody is told again.
    if (m.decision === input.decision && !open && m.decidedByUserId === cell.userId && (last?.text ?? m.decisionNote) === input.note) return null;
    if (input.onAppeal && !open) throw new RuleRefusal("examCell.refuseNoAppeal", 409);
    if (open && !input.onAppeal) throw new RuleRefusal("examCell.refuseAppealWaits", 409);
    if (m.decision && !open && !input.again) throw new RuleRefusal("examCell.refuseDecided", 409);
    const kind = open || (input.again && last?.kind === "APPEAL_DECISION") ? "APPEAL_DECISION" : "DECISION";
    const onDay = input.onDay ?? today(cell);
    assertDay(m, onDay, kind, cell);
    const fileId = input.fileId ? await takeOwnUpload(cell, input.fileId, null, tx) : null;
    const at = new Date();
    // Decided before there were steps: that decision gets its step now, or the new one would stand under its words and its day. Its words stay on the case, for the desk alone: they were not written for the student.
    if (m.decision && m.decidedAt && !m.steps.some((s) => s.kind === "DECISION")) await writeStep(tx, m, { kind: "DECISION", onDay: dateKeyInZone(m.decidedAt, cell.timeZone), text: "", decision: m.decision, byUserId: m.decidedByUserId ?? "", at: m.decidedAt });
    await writeStep(tx, m, { kind, onDay, text: input.note, decision: input.decision, fileId, byUserId: cell.userId, at });
    await tx.malpractice.update({ where: { id: m.id }, data: { decision: input.decision, decidedByUserId: cell.userId, decidedAt: at } });
    await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.malpractice.decide", targetType: "Malpractice", targetId: m.id, meta: { decision: input.decision } }, tx);
    return m;
  });
  if (tell) await tellStudent(tell, "DECIDED");
  return done(malpracticeId);
}

/** What the student is told, each in words that are true of what they then find: a notice or a hearing taken back may leave nothing to read. */
const TELL = {
  WRITTEN: { titleKey: "examCell.notifyUnfairStudent", bodyKey: "examCell.notifyUnfairStudentBody" },
  NOTICE_OFF: { titleKey: "examCell.notifyUnfairNoticeOff", bodyKey: "examCell.notifyUnfairNoticeOffBody" },
  NOTICE_GONE: { titleKey: "examCell.notifyUnfairNoticeOff", bodyKey: "examCell.notifyUnfairNoticeGoneBody" },
  HEARING_OFF: { titleKey: "examCell.notifyUnfairHearingOff", bodyKey: "examCell.notifyUnfairHearingOffBody" },
  HEARING_GONE: { titleKey: "examCell.notifyUnfairHearingOff" },
  DECIDED: { titleKey: "examCell.notifyMalpractice", bodyKey: "examCell.notifyMalpracticeBody" },
} as const;
type Told = keyof typeof TELL;
const tellStudent = (m: Row, what: Told) => notify({ userId: m.student.userId, schoolId: m.schoolId, kind: "SYSTEM", ...TELL[what], url: "/student/exams" });

/** The controllers and the principal, but whoever just wrote. */
async function tellDesk(schoolId: string, but: string, titleKey: "examCell.notifyUnfairWaits" | "examCell.notifyUnfairWritten", c: { id: string; number: string }): Promise<void> {
  const desk = await db.membership.findMany({ where: { schoolId, role: { in: ["EXAM_CONTROLLER", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null, userId: { not: but } }, distinct: ["userId"], select: { userId: true } });
  await Promise.all(desk.map((d) => notify({ userId: d.userId, schoolId, kind: "SYSTEM", titleKey, titleVars: { number: c.number }, url: casePage(c.id) })));
}

/* --------------------------------------------------------- the student's */

/** What a student reads of the steps. OTHER is the exam cell's own; the papers of a hearing can name somebody else. */
const TOLD: readonly string[] = ["SEIZED", "NOTICE", "REPLY", "HEARING", "DECISION", "APPEAL", "APPEAL_DECISION"];
const toldFile = (s: { kind: string; fileId: string | null }) => s.fileId !== null && TOLD.includes(s.kind) && s.kind !== "HEARING";
/** A case is the student's to read from its first notice or hearing, or once it is decided: until then it is a report nobody has put to them. */
const isTold = (m: Pick<Row, "steps" | "decision" | "student">) => m.decision !== null || noticeStands(m);
const mayReply = (m: Row) => !emptied(m) && !m.decision && noticeStands(m);
const mayAppeal = (m: Row) => !emptied(m) && m.decision !== null && m.decision !== "NO_ACTION" && !turns(m).some((s) => s.kind !== "DECISION");

/** Of these students' papers in these sessions: those with a case that has been put to the student, by `session|student`. */
export async function toldOfCase(client: Tx, schoolId: string, sessionIds: readonly string[], students: readonly string[]): Promise<Set<string>> {
  const rows = await client.malpractice.findMany({ where: { schoolId, sessionId: { in: [...sessionIds] }, studentMembershipId: { in: [...students] } }, include: CASE });
  return new Set((await asTheyStand(client, rows)).filter(isTold).map((m) => `${m.sessionId}|${m.studentMembershipId}`));
}

async function student(ctx: ActiveContext) {
  if (!ctx.schoolId || !ctx.membershipId || ctx.role !== "STUDENT") throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "EXAMS");
  return { schoolId: ctx.schoolId, userId: ctx.user.id, membershipId: ctx.membershipId, timeZone: await schoolZone(ctx.schoolId) };
}

export async function myUnfairMeans(ctx: ActiveContext): Promise<MyUnfairMeans> {
  const me = await student(ctx);
  const rows = await asTheyStand(db, await db.malpractice.findMany({ where: { schoolId: me.schoolId, studentMembershipId: me.membershipId }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], include: CASE }));
  return {
    items: rows.filter(isTold).map((m) => ({
      id: m.id,
      number: m.number,
      offenceCode: m.offenceCode,
      sessionName: m.session.name,
      courseCode: m.schedule.courseCode,
      courseName: m.schedule.courseName,
      paperOn: dateKeyInZone(m.schedule.at, me.timeZone),
      note: noticeStands(m) ? m.note : "",
      emptied: emptied(m),
      decision: (m.decision as MyUnfairMeans["items"][number]["decision"]) ?? null,
      decidedOn: turns(m).filter((s) => DECIDED.includes(s.kind)).at(-1)?.onDay ?? (m.decidedAt ? dateKeyInZone(m.decidedAt, me.timeZone) : null),
      steps: m.steps.filter((s) => !s.struckAt && TOLD.includes(s.kind)).map((s) => ({ id: s.id, kind: s.kind as UnfairStepKind, onDay: s.onDay, text: s.text, decision: (s.decision as MyUnfairMeans["items"][number]["decision"]) ?? null, hasFile: toldFile(s) })),
      mayReply: mayReply(m),
      mayAppeal: mayAppeal(m),
    })),
  };
}

/** The student's reply to a notice, or their appeal against the decision, in their own words, which nobody else strikes out. The same words sent twice are one. */
export async function writeMyUnfair(ctx: ActiveContext, input: MyUnfairWrite): Promise<ExamActionResult> {
  const me = await student(ctx);
  if (!(await db.malpractice.findFirst({ where: { id: input.malpracticeId, schoolId: me.schoolId, studentMembershipId: me.membershipId }, select: { id: true } }))) throw noCase();
  const tell = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const m = await held(tx, me.schoolId, input.malpracticeId);
    if (!isTold(m)) throw noCase();
    if (m.steps.some((s) => !s.struckAt && s.kind === input.act && s.byUserId === me.userId && s.text === input.text)) return null;
    if (input.act === "REPLY" && !mayReply(m)) throw new RuleRefusal("examCell.refuseReplyLate", 409);
    if (input.act === "APPEAL" && !mayAppeal(m)) throw new RuleRefusal(!m.decision ? "examCell.refuseAppealEarly" : appealOpen(m) ? "examCell.refuseAppealRunning" : "examCell.refuseAppealOver", 409);
    const fileId = input.fileId ? await takeOwnUpload(me, input.fileId, null, tx) : null;
    await writeStep(tx, m, { kind: input.act, onDay: todayKey(me.timeZone), text: input.text, fileId, byUserId: me.userId });
    await audit({ schoolId: me.schoolId, actorUserId: me.userId, action: "exam.malpractice.step", targetType: "Malpractice", targetId: m.id, meta: { kind: input.act } }, tx);
    return { id: m.id, number: await numbered(tx, m, me.timeZone) };
  });
  if (tell) await tellDesk(me.schoolId, me.userId, "examCell.notifyUnfairWritten", tell);
  return done(input.malpracticeId);
}

/** The paper of one step: for the desk any of them, for the student those of their own case that they are told of. The only way to one: lib/files.ts refuses it to everybody. */
export async function unfairFile(ctx: ActiveContext, malpracticeId: string, stepId: string) {
  const own = ctx.role === "STUDENT" ? await student(ctx) : null;
  const schoolId = own ? own.schoolId : (await deskOf(ctx)).schoolId;
  const m = await load(db, schoolId, malpracticeId);
  const step = m?.steps.find((s) => s.id === stepId);
  if (!m || !step?.fileId) throw noCase();
  if (own && (m.studentMembershipId !== own.membershipId || !isTold(m) || step.struckAt || !toldFile(step))) throw noCase();
  const file = await readStoredFile(step.fileId);
  if (!file) throw noCase();
  return file;
}
