import "server-only";
import { db } from "./db";
import { formCourses } from "./exam-cell";
import { termStatusOf } from "./exam-cell-rules";
import { missedIn } from "./exam-missed-papers";
import { ownSchemesOf } from "./exam-cell-marks";
import { trackCoursesOf } from "./track-credits";

/**
 * A TERM BY THE DEGREE'S OWN PAPERS (29 December 2026). A stored term result says ATKT or FAIL for any paper not passed, one of
 * a minor or honours too, and the student's own papers print it so. A figure of who went on, or who finished without an old
 * paper, is of the degree, which is given without those (track-credits.ts): it reads the terms through here. Only a term with
 * such a failure is judged again, by the papers left: failed, barred for attendance, or not entered for.
 */
export async function byDegreePapers<T extends { runId: string; studentMembershipId: string; status: string }>(schoolId: string, terms: readonly T[]): Promise<T[]> {
  const behind = terms.filter((t) => t.status !== "PASS");
  const tracks = await trackCoursesOf(schoolId, [...new Set(behind.map((t) => t.studentMembershipId))]);
  const asked = behind.filter((t) => tracks.get(t.studentMembershipId)!.beside.size > 0);
  if (asked.length === 0) return [...terms];
  const students = [...new Set(asked.map((t) => t.studentMembershipId))];
  const runs = await db.resultRun.findMany({ where: { schoolId, id: { in: [...new Set(asked.map((t) => t.runId))] } }, select: { id: true, sessionId: true } });
  const sessionIds = runs.map((r) => r.sessionId);
  const [results, missed, forms, schemes] = await Promise.all([
    db.courseResult.findMany({ where: { runId: { in: runs.map((r) => r.id) }, studentMembershipId: { in: students } }, select: { runId: true, studentMembershipId: true, courseId: true, status: true } }),
    missedIn(schoolId, sessionIds, students),
    db.examForm.findMany({ where: { sessionId: { in: sessionIds }, studentMembershipId: { in: students }, coursesJson: { contains: "BARRED" } }, select: { sessionId: true, studentMembershipId: true, coursesJson: true } }),
    ownSchemesOf(schoolId, students),
  ]);
  const sessionOf = new Map(runs.map((r) => [r.id, r.sessionId]));
  const again = new Map(
    asked.map((t) => {
      const mine = <X extends { studentMembershipId: string }>(xs: readonly X[]) => xs.filter((x) => x.studentMembershipId === t.studentMembershipId);
      const here = <X extends { sessionId: string }>(xs: readonly X[]) => xs.filter((x) => x.sessionId === sessionOf.get(t.runId));
      const sat = mine(results).filter((r) => r.runId === t.runId);
      const unsat = [...here(mine(missed)).map((m) => m.courseId), ...here(mine(forms)).flatMap((f) => formCourses(f.coursesJson).filter((c) => c.mark === "BARRED").map((c) => c.courseId))];
      const owed = new Set([...sat.filter((r) => r.status !== "PASS").map((r) => r.courseId), ...unsat.filter((id) => !sat.some((r) => r.courseId === id))]);
      const { beside } = tracks.get(t.studentMembershipId)!;
      const left = [...owed].filter((id) => !beside.has(id)).length;
      return [t, left === owed.size ? t : { ...t, status: termStatusOf(left, schemes.get(t.studentMembershipId)?.rules.atktLimit ?? 0) }] as const;
    }),
  );
  return terms.map((t) => again.get(t) ?? t);
}
