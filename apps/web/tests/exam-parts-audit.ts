/**
 * THE STORED COPIES OF A RESULT BY PARTS, each worked again from what it was made of (23 December 2026): the audit's own
 * arithmetic for a course with its own table of marks (tests/data-audit.test.ts), and held by tests/gap-markdemo.test.ts.
 *
 *   exam-parts    a result's parts add up to its heads and its sums; each pass mark, the grade and passed or failed follow
 *   exam-class    a class by marks, worked again from the run's own rows
 *   exam-carried  a carried mark is the one of the run it names; where that result was corrected afterwards the later one
 *                 is listed, not failed: a published result is never changed by a correction of an earlier one
 *   exam-matched  a row of marks said to be matched has every part matched, and holds their sum
 */
import { readPassingRules } from "@/lib/academics";
import { db } from "@/lib/db";
import { failGradeOf, gradeFor, gradingTableOf, rulesOf } from "@/lib/exam-cell-rules";
import { failedBefore } from "@/lib/marks-carry";
import { classByMarks, readPartMarks, readResultParts } from "@/lib/marks-plan";

export type Problem = { check: "exam-parts" | "exam-class" | "exam-carried" | "exam-matched"; level: "FAIL" | "WARN"; text: string };

const add = (xs: readonly (number | null)[]): number | null => (xs.some((x) => x !== null) ? xs.reduce<number>((a, x) => a + (x ?? 0), 0) : null);
const reaches = (milli: number, percent: number, max: number) => milli * 100 >= percent * max;

/** Every disagreement at one college; empty where all agree, and where no course has a table. */
export async function problemsOfParts(schoolId: string): Promise<Problem[]> {
  const found: Problem[] = [];
  const say = (check: Problem["check"], text: string, level: Problem["level"] = "FAIL") => void found.push({ check, level, text });
  const rows = await db.courseResult.findMany({ where: { schoolId, partsJson: { not: null } }, include: { run: { select: { id: true, sessionId: true, status: true } } } });
  const schemes = new Map((await db.course.findMany({ where: { schoolId, id: { in: [...new Set(rows.map((r) => r.courseId))] } }, select: { id: true, code: true, scheme: { select: { gradingTable: true } } } })).map((c) => [c.id, c]));
  const at = new Map(rows.map((r) => [`${r.runId}|${r.studentMembershipId}|${r.courseId}`, r]));
  const standing = new Map(rows.filter((r) => r.run.status === "PUBLISHED").map((r) => [`${r.run.sessionId}|${r.studentMembershipId}|${r.courseId}`, r]));
  for (const r of rows) {
    const name = `run ${r.runId} student ${r.studentMembershipId} ${schemes.get(r.courseId)?.code ?? r.courseId}`;
    const p = readResultParts(r.partsJson);
    if (!p) {
      say("exam-parts", `${name}: its parts cannot be read`);
      continue;
    }
    const of = (by: string) => add(p.parts.filter((x) => x.givenBy === by).map((x) => x.milli));
    const grace = p.parts.reduce((a, x) => a + x.graceMilli, 0);
    const total = p.parts.reduce((a, x) => a + (x.milli ?? 0) + x.graceMilli, 0);
    const max = p.parts.reduce((a, x) => a + x.maxMilli, 0);
    for (const [what, stored, want] of [["internal", r.internalMilli, of("COLLEGE")], ["external", r.externalMilli, of("EXAMINATION")], ["grace", r.graceMilli, grace], ["total", r.totalMilli, total], ["maximum", r.maxMilli, max]] as const) if (stored !== want) say("exam-parts", `${name}: ${what} ${stored}, its parts give ${want}`);
    for (const x of p.parts) {
      const met = x.minPercent === null ? null : !x.absent && x.milli !== null && reaches(x.milli + x.graceMilli, x.minPercent, x.maxMilli);
      if (met !== x.met) say("exam-parts", `${name}: ${x.name} is said to be ${x.met}, its mark gives ${met}`);
    }
    for (const h of p.heads) {
      const under = p.parts.filter((x) => x.head === h.key);
      const sum = under.reduce((a, x) => a + (x.milli ?? 0) + x.graceMilli, 0);
      const most = under.reduce((a, x) => a + x.maxMilli, 0);
      const met = h.minPercent === null ? null : !under.some((x) => x.absent) && reaches(sum, h.minPercent, most);
      if ((h.milli ?? 0) !== sum || h.maxMilli !== most || h.met !== met) say("exam-parts", `${name}: ${h.name} holds ${h.milli}/${h.maxMilli} ${h.met}, its parts give ${sum}/${most} ${met}`);
    }
    if (p.met !== reaches(total, p.minPercent, max)) say("exam-parts", `${name}: the total is said to be ${p.met}, ${total} of ${max} at ${p.minPercent} % is not`);
    const passed = !p.cancelled && p.met && !p.parts.some((x) => x.absent || x.met === false) && !p.heads.some((h) => h.met === false);
    if (passed !== (r.status === "PASS")) say("exam-parts", `${name}: ${r.status}, its parts give ${passed ? "PASS" : "a fail"}`);
    const table = gradingTableOf(schemes.get(r.courseId)?.scheme.gradingTable);
    const grades = passed ? [gradeFor(Math.floor((total * 100_000) / max), table).grade] : [failGradeOf(table), "AB"];
    if (!grades.includes(r.grade)) say("exam-parts", `${name}: grade ${r.grade}, its parts give ${grades[0]}`);

    for (const x of p.parts.filter((y) => y.carriedFrom)) {
      const mark = (of: (typeof rows)[number] | undefined) => readResultParts(of?.partsJson)?.parts.find((y) => y.key === x.key);
      const won = mark(at.get(`${x.carriedFrom!.runId}|${r.studentMembershipId}|${r.courseId}`));
      const same = (y: typeof won) => y !== undefined && y.milli === x.milli && y.graceMilli === x.graceMilli;
      if (!won || won.carriedFrom || !same(won)) {
        say("exam-carried", `${name}: ${x.name} carried as ${x.milli}, run ${x.carriedFrom!.runId} has ${won ? (won.carriedFrom ? "it carried too" : won.milli) : "none"}`);
        continue;
      }
      const from = at.get(`${x.carriedFrom!.runId}|${r.studentMembershipId}|${r.courseId}`)!;
      const now = standing.get(`${from.run.sessionId}|${r.studentMembershipId}|${r.courseId}`);
      if (r.run.status === "PUBLISHED" && now && now.runId !== from.runId && !same(mark(now))) say("exam-carried", `${name}: ${x.name} was carried as ${x.milli}, and the earlier result was corrected to ${mark(now)?.milli ?? "none"} afterwards; the later result stands until it is run again`, "WARN");
    }
  }

  const seats = await db.studentProgramme.findMany({ where: { schoolId }, select: { studentMembershipId: true, scheme: { select: { passingRules: true } } } });
  const byMarks = new Map(seats.filter((x) => readPassingRules(x.scheme.passingRules)?.classBy === "PERCENT").map((x) => [x.studentMembershipId, rulesOf(x.scheme.passingRules)]));
  const terms = byMarks.size ? await db.termResult.findMany({ where: { schoolId, studentMembershipId: { in: [...byMarks.keys()] }, run: { status: "PUBLISHED" } }, include: { run: { select: { sessionId: true, session: { select: { kind: true } } } } } }) : [];
  for (const term of terms) {
    const mine = await db.courseResult.findMany({ where: { runId: term.runId, studentMembershipId: term.studentMembershipId } });
    const want = classByMarks(mine, { sessionKind: term.run.session.kind, status: term.status, failedBefore: await failedBefore(schoolId, term.run.sessionId, mine) }, byMarks.get(term.studentMembershipId)!).cls;
    if (want !== term.cls) say("exam-class", `run ${term.runId} student ${term.studentMembershipId}: class ${term.cls}, the marks give ${want}`);
  }

  for (const m of await db.examMark.findMany({ where: { schoolId, partsJson: { not: null } }, select: { id: true, matched: true, absent: true, externalMilli: true, partsJson: true } })) {
    const parts = readPartMarks(m.partsJson);
    if (!parts) say("exam-matched", `mark ${m.id}: its parts cannot be read`);
    if (!parts || !m.matched) continue;
    const all = Object.values(parts);
    const open = Object.entries(parts).filter(([, p]) => !p.matched || (p.milli === null && !p.absent)).map(([k]) => k);
    if (open.length > 0) say("exam-matched", `mark ${m.id}: said to be matched, and ${open.join(", ")} is not`);
    else if (m.externalMilli !== add(all.map((p) => p.milli)) || m.absent !== all.every((p) => p.absent)) say("exam-matched", `mark ${m.id}: matched with ${m.externalMilli}, its parts give ${add(all.map((p) => p.milli))}`);
  }
  return found;
}
