import "server-only";
import type { ExamActionResult, ExamWithheldView, MyExams, WithheldReason } from "@edulink/contracts";
import { withheldReasonSchema } from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { cellOf, papersToSit, sessionOf, statusAtLeast } from "./exam-cell";
import { coursesOf, lockedInternalsFor } from "./exam-cell-academics";
import { withoutEarlierClass } from "./attendance-bars";
import { sittingKey } from "./marks-plan";

/**
 * A RESULT HELD BACK. One lost answer book, or one unfair-means case still undecided, would stop the result of a whole
 * session: nothing is computed on a guessed mark. So the controller sets that student aside with a coded reason, the
 * others' results come out, and the student's follows in a corrected run once released. Dues are not a reason and are not
 * on the list. A row is one holding; a student held again has a new one. Who was held in a run is read from the days on
 * the rows.
 */

type Tx = typeof db;

/** The students whose results are held back now. */
export async function heldNow(client: Tx, sessionId: string): Promise<Set<string>> {
  return new Set((await client.examWithheld.findMany({ where: { sessionId, releasedAt: null }, select: { studentMembershipId: true } })).map((h) => h.studentMembershipId));
}

/** Whether somebody was held or released after a run was worked out: that draft no longer says who is in it. */
export const heldSince = async (client: Tx, sessionId: string, at: Date): Promise<boolean> => (await client.examWithheld.count({ where: { sessionId, OR: [{ createdAt: { gt: at } }, { releasedAt: { gt: at } }] } })) > 0;

/** The holdings and releases of a session as a part of the stamp a run compares (marksStamp). */
export async function heldStamp(client: Tx, sessionId: string): Promise<string> {
  const h = await client.examWithheld.aggregate({ where: { sessionId }, _count: { _all: true, releasedAt: true }, _max: { createdAt: true, releasedAt: true } });
  return `${h._count._all}|${h._max.createdAt?.getTime() ?? 0}|${h._count.releasedAt}|${h._max.releasedAt?.getTime() ?? 0}`;
}

/** Held back in a run worked out at that moment: set aside by then, and not released yet. A run gives a result to none of them. */
const heldAt = (run: { sessionId: string; computedAt: Date }) => ({ sessionId: run.sessionId, createdAt: { lte: run.computedAt }, OR: [{ releasedAt: null }, { releasedAt: { gt: run.computedAt } }] });

/** Of a session that has published: those its result stands without, held back still or released since. Their marks are still typed by two people, and their results are to come in a corrected run. */
export async function stillToCome(client: Tx, sessionId: string): Promise<Set<string>> {
  const run = await client.resultRun.findFirst({ where: { sessionId, status: "PUBLISHED" }, select: { sessionId: true, computedAt: true } });
  return new Set(run ? (await client.examWithheld.findMany({ where: heldAt(run), select: { studentMembershipId: true } })).map((h) => h.studentMembershipId) : []);
}

const NAMED = { student: { select: { studentCode: true, user: { select: { name: true } } } } } as const;
const byCode = (a: { code: string | null; name: string }, b: { code: string | null; name: string }) => (a.code ?? a.name).localeCompare(b.code ?? b.name);
const isPublished = async (client: Tx, sessionId: string) => (await client.resultRun.count({ where: { sessionId, status: { in: ["PUBLISHED", "SUPERSEDED"] } } })) > 0;

/** Whom a run worked out at that moment left out, with why; `released` since. */
export async function heldInRun(run: { sessionId: string; computedAt: Date }): Promise<{ studentMembershipId: string; name: string; code: string | null; reason: WithheldReason; released: boolean }[]> {
  const rows = await db.examWithheld.findMany({ where: heldAt(run), orderBy: { createdAt: "asc" }, include: NAMED });
  return [...new Map(rows.map((r) => [r.studentMembershipId, r])).values()].map((r) => ({ studentMembershipId: r.studentMembershipId, name: r.student.user.name, code: r.student.studentCode, reason: withheldReasonSchema.parse(r.reasonCode), released: r.releasedAt !== null })).sort(byCode);
}

export async function withheldView(ctx: ActiveContext, sessionId: string): Promise<ExamWithheldView> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  const [rows, forms, published, latest, cases, toCome] = await Promise.all([
    db.examWithheld.findMany({ where: { sessionId: s.id, releasedAt: null }, include: NAMED }),
    statusAtLeast(s.status, "CONDUCT") ? db.examForm.findMany({ where: { sessionId: s.id, status: "APPROVED" }, select: { studentMembershipId: true, coursesJson: true, ...NAMED } }) : [],
    isPublished(db, s.id),
    db.examMark.findMany({ where: { sessionId: s.id }, orderBy: { version: "asc" }, select: { studentMembershipId: true, courseId: true, matched: true, absent: true, internalMilli: true } }),
    db.malpractice.findMany({ where: { sessionId: s.id, decision: null }, select: { studentMembershipId: true } }),
    stillToCome(db, s.id),
  ]);
  const held = new Set(rows.map((r) => r.studentMembershipId));
  const stands = new Map(latest.map((m) => [sittingKey(m), m]));
  const undecided = new Set(cases.map((c) => c.studentMembershipId));
  // After a publication only somebody whose result is not out may be held (again).
  const others = forms.filter((f) => !held.has(f.studentMembershipId) && (!published || toCome.has(f.studentMembershipId)) && papersToSit(f.coursesJson).length > 0);
  const courses = await coursesOf(cell.schoolId, others.flatMap((f) => papersToSit(f.coursesJson).map((c) => c.courseId)));
  const locks = await withoutEarlierClass(cell.schoolId, s.termId, await lockedInternalsFor(cell.schoolId, [...courses.keys()]));
  // A run waits for the examination's mark and for the college's. An old paper of a course with its own table carries the
  // college's from an earlier session, so it is not asked for here.
  const waits = (studentMembershipId: string, c: { courseId: string; kind: string }) => {
    const key = sittingKey({ studentMembershipId, courseId: c.courseId });
    const [m, course] = [stands.get(key), courses.get(c.courseId)];
    if (!m?.matched) return true;
    return !m.absent && m.internalMilli === null && (course?.rules.internalMax ?? 0) > 0 && !locks.has(key) && !(course?.plan && c.kind === "BACKLOG");
  };
  const nameOf = (f: { student: { studentCode: string | null; user: { name: string } } }) => ({ name: f.student.user.name, code: f.student.studentCode });
  return {
    canWrite: cell.canWrite,
    published,
    standing: rows.map((r) => ({ studentMembershipId: r.studentMembershipId, ...nameOf(r), reason: withheldReasonSchema.parse(r.reasonCode), note: r.note, heldAt: r.createdAt.toISOString() })).sort(byCode),
    released: published ? others.map((f) => ({ studentMembershipId: f.studentMembershipId, ...nameOf(f) })).sort(byCode) : [],
    others: others
      .map((f) => ({
        studentMembershipId: f.studentMembershipId,
        ...nameOf(f),
        waiting: papersToSit(f.coursesJson).filter((c) => waits(f.studentMembershipId, c)).map((c) => courses.get(c.courseId)?.code ?? "—").sort(),
        undecided: undecided.has(f.studentMembershipId),
      }))
      .sort((a, b) => Number(b.waiting.length > 0 || b.undecided) - Number(a.waiting.length > 0 || a.undecided) || byCode(a, b)),
  };
}

/** One student's result held back, before it is out. Pressed again it is the same holding, with the reason and the note as last written. */
export async function holdResult(ctx: ActiveContext, sessionId: string, input: { studentMembershipId: string; reason: WithheldReason; note?: string }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  if (!statusAtLeast(s.status, "CONDUCT")) throw new RuleRefusal("examCell.refuseHoldNow", 409);
  const note = input.note?.trim() ?? "";
  const { id, changed } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    // The session first, as a run and a publication take it: a holding is in the run being worked out or makes it stale.
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    const form = await tx.examForm.findUnique({ where: { sessionId_studentMembershipId: { sessionId: s.id, studentMembershipId: input.studentMembershipId } }, select: { status: true, schoolId: true } });
    if (form?.schoolId !== cell.schoolId || form.status !== "APPROVED") throw new RuleRefusal("examCell.refuseHoldNotEntered", 422, undefined, "studentMembershipId");
    if ((await isPublished(tx, s.id)) && !(await stillToCome(tx, s.id)).has(input.studentMembershipId)) throw new RuleRefusal("examCell.refuseHoldOut", 409, undefined, "studentMembershipId");
    const had = await tx.examWithheld.findFirst({ where: { sessionId: s.id, studentMembershipId: input.studentMembershipId, releasedAt: null }, select: { id: true, reasonCode: true, note: true } });
    if (had?.reasonCode === input.reason && had.note === note) return { id: had.id, changed: false };
    if (had) await tx.examWithheld.update({ where: { id: had.id }, data: { reasonCode: input.reason, note } });
    return { id: had?.id ?? (await tx.examWithheld.create({ data: { schoolId: cell.schoolId, sessionId: s.id, studentMembershipId: input.studentMembershipId, reasonCode: input.reason, note, byUserId: cell.userId, createdAt: new Date() }, select: { id: true } })).id, changed: true };
  });
  // The code alone: the note stays on the row (TA-409).
  if (changed) await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.result.hold", targetType: "ExamWithheld", targetId: id, meta: { sessionId: s.id, reason: input.reason } });
  return { ok: true, id, count: null };
}

/** The holding ended: the student is in the next run. After a publication that is a corrected run, which the principal publishes. */
export async function releaseResult(ctx: ActiveContext, sessionId: string, input: { studentMembershipId: string }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  const id = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    const had = await tx.examWithheld.findFirst({ where: { sessionId: s.id, studentMembershipId: input.studentMembershipId, releasedAt: null }, select: { id: true } });
    if (had) await tx.examWithheld.update({ where: { id: had.id }, data: { releasedAt: new Date(), releasedByUserId: cell.userId } });
    return had?.id ?? null;
  });
  // A second press finds nothing to release and says nothing more.
  if (id) await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.result.release", targetType: "ExamWithheld", targetId: id, meta: { sessionId: s.id } });
  return { ok: true, id, count: null };
}

/**
 * THE REASON A STUDENT IS TOLD, a code, or null: ask the exam cell. Until a notice or a hearing of the case has been put to
 * them, nobody has told the student of an open case of unfair means, and this is not where they learn of it. A record that
 * is being checked is said the same way, so that no reason given does not itself say which it is.
 */
export async function reasonsTold(schoolId: string, held: readonly { sessionId: string; studentMembershipId: string; reasonCode: string }[]): Promise<(h: { sessionId: string; studentMembershipId: string; reasonCode: string }) => WithheldReason | null> {
  const open = held.filter((h) => h.reasonCode === "UNFAIR_MEANS_OPEN");
  const { toldOfCase } = await import("./exam-unfair");
  const told = open.length ? await toldOfCase(db, schoolId, open.map((h) => h.sessionId), open.map((h) => h.studentMembershipId)) : new Set<string>();
  return (h) => {
    const reason = withheldReasonSchema.parse(h.reasonCode);
    if (reason === "RECORD_CHECK") return null;
    return reason === "UNFAIR_MEANS_OPEN" && !told.has(`${h.sessionId}|${h.studentMembershipId}`) ? null : reason;
  };
}

/**
 * The examinations whose results are out without this student's: it was held back, and stands so or was released and
 * waits for the corrected result. Nothing is said before the others' results are out. The reason, a code and never the
 * note, is the student's own to read, where it may be told (reasonsTold).
 */
export async function myHeldResults(schoolId: string, studentMembershipId: string, own: boolean): Promise<NonNullable<MyExams["heldBack"]>> {
  const rows = await db.examWithheld.findMany({ where: { schoolId, studentMembershipId, session: { runs: { some: { status: "PUBLISHED" } } } }, orderBy: { createdAt: "desc" }, distinct: ["sessionId"], select: { sessionId: true, studentMembershipId: true, reasonCode: true, releasedAt: true, session: { select: { name: true, runs: { where: { status: "PUBLISHED" }, select: { computedAt: true } } } } } });
  const told = await reasonsTold(schoolId, own ? rows : []);
  // Released before the published run was worked out: the result is in it.
  return rows
    .filter((r) => r.releasedAt === null || r.session.runs.every((run) => run.computedAt < r.releasedAt!))
    .map((r) => ({ sessionId: r.sessionId, sessionName: r.session.name, reason: own && r.releasedAt === null ? told(r) : null, released: r.releasedAt !== null }));
}
