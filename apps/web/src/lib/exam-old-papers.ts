import "server-only";
import { attendAgainSchema, type AttendAgain } from "@edulink/contracts";
import { dateKeyInZone } from "./dates";
import { db } from "./db";
import { barsStanding, EVER_SHORT, type Bar } from "./attendance-bars";
import { coursesOf, lockedInternalsFor } from "./exam-cell-academics";
import { backlogLapsed, lastDayOf, mayLapseIfLeft } from "./exam-cell-rules";
import { carriedParts, paperLimits, sittingKey, waitsForCollegeMarks } from "./marks-carry";
import { collegeZone } from "./on-the-rolls";

/**
 * WHERE EACH OPEN OLD PAPER STANDS TODAY (23 December 2026): until when it may be sat, and whether there is anything to
 * sit. The forms, the student's own door, the controller's order and every list of old papers read it here, so that none
 * offers what another refuses.
 */
export type OldPaper = {
  /** The last day it may be sat, a date key. */
  lastDay: string;
  lapsed: boolean;
  /** Left out of this examination, it may find no later one before its last day. */
  mayLapse: boolean;
  /** Every examination part was passed and only the college's own marks were failed: nothing is sat until the college locks new ones. */
  waits: boolean;
  /** Barred for attendance with nothing sat since, not condoned and not attended again up to the limit: its classes are attended again before it is sat (attendance-bars.ts). */
  again: Bar | null;
  /**
   * What a form already prepared lets go of when the forms are prepared again, and is not sent with. A paper past the
   * seven years alone stays on it, as it did before programmes had a limit of their own.
   */
  comesOff: boolean;
};

/** The college's own day of an instant, as the date the rules count years from: a result published at two at night in India is of that day, not of the day before by Greenwich. */
export const collegeDayOf = (at: Date, zone: string): Date => new Date(`${dateKeyInZone(at, zone)}T00:00:00Z`);

export async function oldPapersOf(schoolId: string, papers: readonly { studentMembershipId: string; courseId: string; firstFailedAt: Date }[], today: string): Promise<Map<string, OldPaper>> {
  const [limits, owed, bars, zone] = await Promise.all([paperLimits(schoolId, papers.map((p) => p.studentMembershipId)), carriedParts(schoolId, null, papers), barsStanding(schoolId, papers), collegeZone(schoolId)]);
  // With no result before it a paper is sat whole, whatever its table.
  const passed = papers.filter((p) => {
    const at = owed.get(sittingKey(p));
    return at?.last && at.sit.length === 0;
  });
  const locks = await lockedInternalsFor(schoolId, passed.map((p) => p.courseId));
  const waiting = new Set(passed.map(sittingKey).filter((key) => waitsForCollegeMarks(owed.get(key), locks.get(key))));
  return new Map(
    papers.map((p): [string, OldPaper] => {
      const limit = limits.get(p.studentMembershipId);
      const failedOn = collegeDayOf(p.firstFailedAt, zone);
      const lapsed = backlogLapsed(failedOn, today, limit);
      const bar = bars.get(sittingKey(p));
      const again = bar && !bar.lifted ? bar : null;
      const waits = !again && waiting.has(sittingKey(p));
      const lastDay = lastDayOf(failedOn, limit);
      return [sittingKey(p), { lastDay, lapsed, mayLapse: mayLapseIfLeft(failedOn, today, limit), waits, again, comesOff: waits || again !== null || (lapsed && lastDay !== lastDayOf(failedOn)) }];
    }),
  );
}

/** One student's own, for their pages and a guardian's. */
export async function myAttendAgain(schoolId: string, today: string, term: Parameters<typeof attendAgainOf>[2], studentMembershipId: string): Promise<AttendAgain[]> {
  return (await attendAgainOf(schoolId, today, term, studentMembershipId)).map((row) => attendAgainSchema.parse(row));
}

export type StudentAttendAgain = AttendAgain & { studentMembershipId: string; studentName: string; studentCode: string | null };

/**
 * WHAT IS STILL TO BE ATTENDED AGAIN, one student's or the college's, by name: the subjects barred for attendance that
 * may still be sat, each with how it stands in `term`. Somebody who has left, or has no running seat, has none.
 */
export async function attendAgainOf(schoolId: string, today: string, term: { id: string; startsOn: string; endsOn: string } | null, studentMembershipId?: string): Promise<StudentAttendAgain[]> {
  const open = await db.backlog.findMany({
    where: { schoolId, status: "OPEN", ...(studentMembershipId ? { studentMembershipId } : {}), student: { status: "ACTIVE", leftAt: null, academicSeat: { status: "ACTIVE" }, ...EVER_SHORT } },
    select: { studentMembershipId: true, courseId: true, firstFailedAt: true, student: { select: { studentCode: true, user: { select: { name: true, preferredName: true } } } } },
  });
  if (open.length === 0) return [];
  const at = await oldPapersOf(schoolId, open, today);
  const rows = open.flatMap((b) => {
    const p = at.get(sittingKey(b))!;
    return p.again && !p.lapsed ? [{ b, bar: p.again, lastDay: p.lastDay }] : [];
  });
  if (rows.length === 0) return [];
  const running = term && term.endsOn >= today ? term : null;
  const courseIds = [...new Set(rows.map((r) => r.b.courseId))];
  const [courses, barTerms, offered, registered] = await Promise.all([
    coursesOf(schoolId, courseIds),
    db.academicTerm.findMany({ where: { schoolId, id: { in: [...new Set(rows.map((r) => r.bar.termId))] } }, select: { id: true, startsOn: true } }),
    running ? db.courseOffering.findMany({ where: { schoolId, termId: running.id, courseId: { in: courseIds } }, select: { courseId: true } }) : [],
    running ? db.courseRegistration.findMany({ where: { schoolId, termId: running.id, status: "REGISTERED", studentMembershipId: { in: [...new Set(rows.map((r) => r.b.studentMembershipId))] }, offering: { courseId: { in: courseIds } } }, select: { studentMembershipId: true, offering: { select: { courseId: true } } } }) : [],
  ]);
  const barredOn = new Map(barTerms.map((x) => [x.id, x.startsOn]));
  const taught = new Set(offered.map((o) => o.courseId));
  const on = new Set(registered.map((r) => sittingKey({ studentMembershipId: r.studentMembershipId, courseId: r.offering.courseId })));
  return rows
    .map(({ b, bar, lastDay }): StudentAttendAgain => ({
      studentMembershipId: b.studentMembershipId,
      studentName: b.student.user.preferredName ?? b.student.user.name,
      studentCode: b.student.studentCode,
      courseId: b.courseId,
      courseCode: courses.get(b.courseId)?.code ?? "—",
      courseName: courses.get(b.courseId)?.name ?? "—",
      barredTerm: bar.termName,
      percent: bar.percent,
      threshold: bar.threshold,
      lastDay,
      thisTerm: !running || (barredOn.get(bar.termId) ?? "") >= running.startsOn ? null : on.has(sittingKey(b)) ? "REGISTERED" : taught.has(b.courseId) ? "TAUGHT" : "NOT_TAUGHT",
    }))
    .sort((a, b) => a.studentName.localeCompare(b.studentName) || a.studentMembershipId.localeCompare(b.studentMembershipId) || a.courseCode.localeCompare(b.courseCode));
}
