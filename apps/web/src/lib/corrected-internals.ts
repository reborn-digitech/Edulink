import "server-only";
import type { LockTotals } from "@edulink/contracts";
import { db } from "./db";
import { lockTotals } from "./academics-assessment";
import { readJsonArray } from "./json";
import { readMarksPlan, sittingKey, type LockedMarks, type SittingKey } from "./marks-plan";

type Tx = typeof db;

/**
 * THE COLLEGE'S OWN TOTALS BEFORE AN AGREED CORRECTION (internal-corrections.ts), each with the corrected total that took
 * its place. The university's file copies the college's internal total and is often sent again whole: a figure in it that
 * is one of these is the old total copied once more, never a figure of the university's own, and the corrected one stands.
 *
 * Read from two places: the locked total of the class a run reads (`locks`) with its agreed corrections taken back one by
 * one, which also knows a total that no file had brought yet, and those of the term's other class that the student has
 * left since, as the university may have been sent that one's list, also where the correction was agreed to in the new class; and the versions of the mark that a correction replaced in
 * this session, for a result that keeps to an earlier class. The caller holds the session's row, as whoever agrees to a
 * correction takes it first.
 */
export async function totalsBeforeCorrection(tx: Tx, at: { schoolId: string; sessionId: string }, locks: ReadonlyMap<string, Pick<LockedMarks, "lockedAt">>, studentIds: readonly string[], courseIds: readonly string[]): Promise<Map<SittingKey, Map<number, number>>> {
  const out = new Map<SittingKey, Map<number, number>>();
  const agreed = await tx.internalCorrection.findMany({
    where: { schoolId: at.schoolId, status: "AGREED", studentMembershipId: { in: [...studentIds] }, offering: { courseId: { in: [...courseIds] } } },
    orderBy: [{ decidedAt: "desc" }, { id: "desc" }],
    select: { studentMembershipId: true, componentId: true, offeringId: true, fromTenths: true, decidedAt: true, offering: { select: { courseId: true, termId: true } } },
  });
  if (!agreed.length) return out;
  const students = [...new Set(agreed.map((x) => x.studentMembershipId))];
  const keep = (key: SittingKey, before: number, now: number) => void out.set(key, (out.get(key) ?? new Map<number, number>()).set(before, now));

  const versions = await tx.examMark.findMany({ where: { sessionId: at.sessionId, studentMembershipId: { in: students } }, orderBy: { version: "asc" }, select: { studentMembershipId: true, courseId: true, internalMilli: true, source: true } });
  for (const key of new Set(versions.map(sittingKey))) {
    const mine = versions.filter((v) => sittingKey(v) === key);
    const changes = mine.flatMap((v, i) => (v.source === "CORRECTION" && v.internalMilli !== null && mine[i - 1] && mine[i - 1]!.internalMilli !== null && mine[i - 1]!.internalMilli !== v.internalMilli ? [{ before: mine[i - 1]!.internalMilli!, now: v.internalMilli }] : []));
    for (const x of changes) keep(key, x.before, changes.at(-1)!.now);
  }

  const classes = await tx.internalLock.findMany({
    where: { schoolId: at.schoolId, offering: { courseId: { in: [...new Set(agreed.map((x) => x.offering.courseId))] } } },
    select: { offeringId: true, termId: true, lockedAt: true, totalsJson: true, offering: { select: { courseId: true, course: { select: { marksPlan: true } }, components: { select: { id: true, maxMarks: true, weight: true, partKey: true, marks: { where: { studentMembershipId: { in: students } }, select: { studentMembershipId: true, marksTenths: true } } } }, registrations: { where: { studentMembershipId: { in: students } }, select: { studentMembershipId: true, registeredAt: true } } } } },
  });
  const totalsIn = new Map(classes.map((k) => [k.offeringId, readJsonArray<LockTotals[number]>(k.totalsJson)]));
  /** The student's total as a run reads it now, with the term of its class. */
  const standing = (key: SittingKey, studentMembershipId: string, courseId: string) => {
    const of = classes.find((k) => k.offering.courseId === courseId && locks.get(key)?.lockedAt.getTime() === k.lockedAt.getTime() && totalsIn.get(k.offeringId)!.some((x) => x.studentMembershipId === studentMembershipId));
    return of && { termId: of.termId, offeringId: of.offeringId, milli: totalsIn.get(of.offeringId)!.find((x) => x.studentMembershipId === studentMembershipId)!.totalHundredths * 10 };
  };
  // Corrected in the class the student moved to: the total of the one they left is the former one.
  for (const k of classes) {
    for (const { studentMembershipId, totalHundredths } of totalsIn.get(k.offeringId)!) {
      const key = sittingKey({ studentMembershipId, courseId: k.offering.courseId });
      if (!agreed.some((x) => x.studentMembershipId === studentMembershipId && x.offering.courseId === k.offering.courseId && x.offering.termId === k.termId && x.offeringId !== k.offeringId && x.decidedAt! >= k.lockedAt)) continue;
      const now = standing(key, studentMembershipId, k.offering.courseId);
      if (now && now.termId === k.termId && now.offeringId !== k.offeringId) keep(key, totalHundredths * 10, now.milli);
    }
  }
  for (const k of classes.filter((x) => agreed.some((a) => a.offeringId === x.offeringId))) {
    const { courseId, components, course, registrations } = k.offering;
    const totals = totalsIn.get(k.offeringId)!;
    // By part where the lock was made by the course's own table, as decideInternalCorrection works a total out.
    const plan = totals.some((x) => x.parts) ? readMarksPlan(course.marksPlan) : null;
    for (const { studentMembershipId } of totals) {
      const key = sittingKey({ studentMembershipId, courseId });
      // Only what was corrected after the class was locked, and only in the term whose lock the run reads.
      const since = agreed.filter((x) => x.offeringId === k.offeringId && x.studentMembershipId === studentMembershipId && x.decidedAt! >= k.lockedAt);
      const now = since.length ? standing(key, studentMembershipId, courseId) : undefined;
      if (!now || now.termId !== k.termId) continue;
      // Whoever joined after the lock was given every mark this way, and had no total until the last test had one.
      const joined = registrations.find((r) => r.studentMembershipId === studentMembershipId);
      const firstOf = (componentId: string) => since.filter((x) => x.componentId === componentId).at(-1);
      const late = Boolean(joined && joined.registeredAt > k.lockedAt) && components.every((q) => firstOf(q.id)?.fromTenths === null);
      const marks = new Map(components.map((q) => [q.id, q.marks.find((m) => m.studentMembershipId === studentMembershipId)?.marksTenths ?? null]));
      for (const x of since) {
        if (late && firstOf(x.componentId) === x) break;
        marks.set(x.componentId, x.fromTenths);
        const [then] = lockTotals(components.map((q) => ({ ...q, marks: [{ studentMembershipId, marksTenths: marks.get(q.id)! }] })), [studentMembershipId], plan);
        keep(key, then!.totalHundredths * 10, now.milli);
      }
    }
  }
  // A total that came back to what it was, as 12 put to 21 and back to 12, is no former one.
  for (const [, of] of out) for (const [before, now] of of) if (before === now) of.delete(before);
  return out;
}
