import "server-only";
import { db } from "./db";
import { coursesOf } from "./exam-cell-academics";
import type { PaperLimit } from "./exam-cell-rules";
import { sessionsFirstPublished, sessionsFirstWorkedOut } from "./exam-first-published";
import { carryFrom, partsToSit, readResultParts, sittingKey, type CarriedMark, type LockedMarks, type Sitting, type SittingKey } from "./marks-plan";

/**
 * WHAT A STUDENT BRINGS FROM EARLIER RESULTS (24 December 2026): the marks of a course carried from the last published
 * result before a session, the courses failed before it, and what an old paper's last day is counted from. Carried marks
 * are read from that result each time and never typed again. The rules are in marks-plan.ts and exam-cell-rules.ts; these
 * functions only read, and are bound to the college by the caller.
 */

/** The key of every map here, and of `lockedInternalsFor`: the student, then the course. */
export { sittingKey };
type Client = typeof db;

/** The published results of these students in these courses that came out before the session's own first one, oldest first; all of them without a session. */
async function earlierResults(schoolId: string, sessionId: string | null, sitting: readonly Sitting[], client: Client) {
  if (sitting.length === 0) return [];
  const asked = new Set(sitting.map(sittingKey));
  const rows = (
    await client.courseResult.findMany({
      where: { schoolId, studentMembershipId: { in: [...new Set(sitting.map((s) => s.studentMembershipId))] }, courseId: { in: [...new Set(sitting.map((s) => s.courseId))] }, run: { status: "PUBLISHED", ...(sessionId ? { sessionId: { not: sessionId } } : {}) } },
      select: { studentMembershipId: true, courseId: true, status: true, partsJson: true, run: { select: { id: true, sessionId: true, session: { select: { name: true } } } } },
    })
  ).filter((r) => asked.has(sittingKey(r)));
  const first = await sessionsFirstPublished([...(sessionId ? [sessionId] : []), ...rows.map((r) => r.run.sessionId)], client);
  const own = (sessionId ? first.get(sessionId) : undefined) ?? Infinity;
  const at = (r: (typeof rows)[number]) => first.get(r.run.sessionId) ?? 0;
  return rows.filter((r) => at(r) < own).sort((a, b) => at(a) - at(b));
}

export type Carry = {
  /** By part: the mark kept, and the published run and session it was won in. */
  carried: Record<string, CarriedMark>;
  /** The keys of the examination parts to sit now, in the table's order. None: the course waits for new college marks. */
  sit: string[];
  /** The result it was read from; null where the student has none before. `computedAt` is when that session's result was first worked out, and not a correction of it: a lock later than that holds new college marks. */
  last: { runId: string; sessionId: string; computedAt: Date } | null;
};

/**
 * FOR EACH STUDENT AND COURSE SAT IN A SESSION, the examination parts carried and those to sit, by `sittingKey`. Only
 * courses with their own table are in the answer: without one there are no parts, and every paper is sat whole.
 * `sessionId` null asks what is owed now. A correction of the session itself reads what stood before it, never a later
 * result. Inside a transaction, hand over its client.
 */
export async function carriedParts(schoolId: string, sessionId: string | null, sitting: readonly Sitting[], client: Client = db): Promise<Map<string, Carry>> {
  const courses = await coursesOf(schoolId, sitting.map((s) => s.courseId), client);
  const planned = sitting.filter((s) => courses.get(s.courseId)?.plan);
  const last = new Map((await earlierResults(schoolId, sessionId, planned, client)).map((r) => [sittingKey(r), r]));
  const workedOut = await sessionsFirstWorkedOut([...last.values()].map((r) => r.run.sessionId), client);
  const failed = [...last.values()].filter((r) => r.status !== "PASS");
  const cancelled = failed.length
    ? await client.malpractice.findMany({
        where: { schoolId, sessionId: { in: [...new Set(failed.map((r) => r.run.sessionId))] }, studentMembershipId: { in: [...new Set(failed.map((r) => r.studentMembershipId))] }, decision: { in: ["CANCEL_PAPER", "CANCEL_SESSION"] } },
        select: { sessionId: true, studentMembershipId: true, decision: true, schedule: { select: { courseId: true } } },
      })
    : [];
  return new Map(
    planned.map((s): [string, Carry] => {
      const plan = courses.get(s.courseId)!.plan!;
      const r = last.get(sittingKey(s));
      const parts = r && r.status !== "PASS" ? readResultParts(r.partsJson) : null;
      const cut = cancelled.some((m) => m.sessionId === r?.run.sessionId && m.studentMembershipId === s.studentMembershipId && (m.decision === "CANCEL_SESSION" || m.schedule.courseId === s.courseId));
      const carried = r && parts ? carryFrom(plan, parts, { runId: r.run.id, sessionName: r.run.session.name }, cut) : {};
      return [sittingKey(s), { carried, sit: partsToSit(plan, carried).map((p) => p.key), last: r ? { runId: r.run.id, sessionId: r.run.sessionId, computedAt: workedOut.get(r.run.sessionId)! } : null }];
    }),
  );
}

/** Whether a student has nothing to sit and nothing new to be judged by: every examination part is kept, and no college marks were locked since the result that failed. */
export const waitsForCollegeMarks = (carry: Carry | undefined, lock: Pick<LockedMarks, "lockedAt"> | null | undefined): boolean =>
  Boolean(carry?.last && carry.sit.length === 0 && !(lock && lock.lockedAt > carry.last.computedAt));

/** Which of these were failed in a published result before the session, by `sittingKey`: a class by marks is a first attempt's alone. */
export async function failedBefore(schoolId: string, sessionId: string, sitting: readonly Sitting[], client: Client = db): Promise<Set<SittingKey>> {
  return new Set((await earlierResults(schoolId, sessionId, sitting, client)).filter((r) => r.status !== "PASS").map(sittingKey));
}

/** What `lastDayOf` counts each student's old papers from: the programme's most years, the day of admission and the entry year of the seat. A student with no seat is not in the answer, and today's rule stays. */
export async function paperLimits(schoolId: string, studentIds: readonly string[]): Promise<Map<string, PaperLimit>> {
  const ids = [...new Set(studentIds)];
  if (ids.length === 0) return new Map();
  const [seats, records] = await Promise.all([
    db.studentProgramme.findMany({ where: { schoolId, studentMembershipId: { in: ids } }, select: { studentMembershipId: true, entryYear: true, programme: { select: { maxYears: true } } } }),
    db.pupilRecord.findMany({ where: { schoolId, studentMembershipId: { in: ids } }, select: { studentMembershipId: true, admissionDate: true } }),
  ]);
  const admitted = new Map(records.map((r) => [r.studentMembershipId, r.admissionDate?.toISOString().slice(0, 10) ?? null]));
  return new Map(seats.map((s) => [s.studentMembershipId, { maxYears: s.programme.maxYears, admittedOn: admitted.get(s.studentMembershipId) ?? null, entryYear: s.entryYear }]));
}
