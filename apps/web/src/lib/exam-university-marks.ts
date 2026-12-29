import "server-only";
import type { ExamDifferences } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import type { ActiveContext } from "./session";
import { cellOf, sessionOf } from "./exam-cell";
import { coursesOf } from "./exam-cell-academics";
import type { ResultFileRow } from "./exam-cell-rules";
import { sittingKey } from "./marks-plan";

/**
 * THE UNIVERSITY'S OWN TOTAL AND GRADE, as its result file prints them. They are kept beside the marks and no result
 * reads them: the run works out its own, and what differs is listed for the exam cell to look into.
 */

type Tx = typeof db;
export type UniversityMarks = { universityTotalMilli: number | null; universityGrade: string | null };
/** What a rewritten mark holds when the new file gives neither: the old file's total was of the old marks. */
export const NO_UNIVERSITY: UniversityMarks = { universityTotalMilli: null, universityGrade: null };

/**
 * The total and the grade of one result, from its line or, of a course given a line a part, from its lines. Null where
 * the file gives neither. Lines that name two totals are giving each part's own, which is no total of the course: none is kept.
 */
export function universityOf(lines: readonly Pick<ResultFileRow, "university">[]): UniversityMarks | null {
  const one = <T,>(xs: readonly (T | null | undefined)[]): T | null => {
    const said = [...new Set(xs.filter((x): x is T => x !== null && x !== undefined))];
    return said.length === 1 ? said[0]! : null;
  };
  const found = { universityTotalMilli: one(lines.map((l) => l.university?.totalMilli)), universityGrade: one(lines.map((l) => l.university?.grade)) };
  return found.universityTotalMilli === null && found.universityGrade === null ? null : found;
}

/** Written on the mark that stands, whatever its source, where the file brings no new one. True where the file gave something to keep. */
export async function keepUniversity(tx: Tx, mark: { id: string; updatedAt: Date } & UniversityMarks, theirs: UniversityMarks | null): Promise<boolean> {
  if (!theirs) return false;
  // The marks are as they were, so the mark keeps its time: publishing refuses a run older than a mark (publishRun).
  if (mark.universityTotalMilli !== theirs.universityTotalMilli || mark.universityGrade !== theirs.universityGrade) await tx.examMark.update({ where: { id: mark.id }, data: { ...theirs, updatedAt: mark.updatedAt } });
  return true;
}

const ABSENT = ["AB", "ABS", "ABSENT"];
const plain = (grade: string) => {
  const g = grade.toUpperCase().replace(/\s+/g, "");
  return ABSENT.includes(g) ? "AB" : g;
};

export const DIFFERENCES_PAGE = 50;
/**
 * Where the file and a run differ (the latest run, when none is named), by student and course. The mark read is the newest
 * that holds either figure, as a later version (a grace, a correction) carries neither; but nothing older than the newest
 * one a file brought, as an older file's total was of the marks before. A result the run does not have is
 * counted and not named: one held back is among them, and nothing here says so.
 */
export async function universityDifferences(ctx: ActiveContext, sessionId: string, query: { runId?: string; page?: number } = {}): Promise<ExamDifferences> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  const [run, marks] = await Promise.all([
    db.resultRun.findFirst({ where: { sessionId: s.id, ...(query.runId ? { id: query.runId } : {}) }, orderBy: { number: "desc" }, select: { id: true, number: true } }),
    db.examMark.findMany({ where: { sessionId: s.id, OR: [{ source: "IMPORT" }, { universityTotalMilli: { not: null } }, { universityGrade: { not: null } }] }, orderBy: { version: "asc" }, select: { source: true, studentMembershipId: true, courseId: true, universityTotalMilli: true, universityGrade: true } }),
  ]);
  if (query.runId && !run) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  const theirs = new Map<string, (typeof marks)[number]>();
  for (const m of marks) {
    if (m.universityTotalMilli !== null || m.universityGrade !== null) theirs.set(sittingKey(m), m);
    else if (m.source === "IMPORT") theirs.delete(sittingKey(m));
  }
  const results = run && theirs.size > 0 ? await db.courseResult.findMany({ where: { runId: run.id }, select: { studentMembershipId: true, courseId: true, totalMilli: true, grade: true, status: true } }) : [];
  const compared = results.flatMap((r) => {
    const m = theirs.get(sittingKey(r));
    if (!m) return [];
    // An absent student's total is the college's own marks alone here, and nought in some files: no difference to look into.
    const totalDiffers = m.universityTotalMilli !== null && m.universityTotalMilli !== r.totalMilli && !(r.status === "ABSENT" && m.universityTotalMilli === 0);
    return [{ ...r, ...m, totalDiffers, gradeDiffers: m.universityGrade !== null && plain(m.universityGrade) !== plain(r.grade) }];
  });
  const differing = compared.filter((r) => r.totalDiffers || r.gradeDiffers);
  const [courses, people] = await Promise.all([
    coursesOf(cell.schoolId, differing.map((r) => r.courseId)),
    differing.length ? db.membership.findMany({ where: { id: { in: [...new Set(differing.map((r) => r.studentMembershipId))] } }, select: { id: true, studentCode: true, user: { select: { name: true } } } }) : [],
  ]);
  const of = new Map(people.map((p) => [p.id, p]));
  const rows = differing
    .map((r) => ({ ...r, name: of.get(r.studentMembershipId)?.user.name ?? "—", code: of.get(r.studentMembershipId)?.studentCode ?? null, courseCode: courses.get(r.courseId)?.code ?? "—" }))
    .sort((a, b) => (a.code ?? a.name).localeCompare(b.code ?? b.name) || a.courseCode.localeCompare(b.courseCode));
  const page = Math.min(Math.max(1, query.page ?? 1), Math.max(1, Math.ceil(rows.length / DIFFERENCES_PAGE)));
  return { run, kept: theirs.size, compared: compared.length, notInRun: run ? theirs.size - compared.length : 0, total: rows.length, page, pageSize: DIFFERENCES_PAGE, rows: rows.slice((page - 1) * DIFFERENCES_PAGE, page * DIFFERENCES_PAGE) };
}
