import "server-only";
import { SOCIAL_CATEGORIES, type ExamAnalytics, type ResultGroupRow, type ResultGroups, type ResultRankList } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { readMissed } from "./attendance-bars";
import { categoryWords, recordedCategory } from "./category-seat";
import { analysisReader, LEAST_IN_GROUP } from "./exam-analysis-access";
import { formCourses } from "./exam-cell";
import { coursesOf, studentIdsOf, termOf } from "./exam-cell-academics";
import { coursesThatTell, examAnalytics, publishedRows, resultsByMarks } from "./exam-cell-marks";
import { csvFileName, csvLine } from "./exam-cell-rules";
import { resultsOfYears } from "./final-year-results";
import { getT } from "./i18n/server";
import type { Translate, TranslationKey } from "./i18n/dictionary";
import type { ActiveContext } from "./session";

/**
 * RESULTS BY PROGRAMME, GENDER, CATEGORY AND GRADE, AND THE RANK LIST OF A PROGRAMME, from published results alone.
 *
 * The groups count STUDENTS, where the course tables of the same page count papers: who sat at least one of the term's own
 * papers in a main examination, and who of them passed every one. A paper that attendance or a form not sent kept the
 * student from was not passed. An old paper sat on the same form changes nothing here, as in the accreditation figures.
 * A result held back is in no published run, so it is in none of these, and nothing names it.
 *
 * Nothing is stored. The final year's figures are those of final-year-results.ts, so that the survey, the yearly report
 * and this page give one number.
 */

type Count = { key: string; label: string; appeared: number; passed: number };
const shown = (r: Count): ResultGroupRow => ({ ...r, passRatePercent: r.appeared ? Math.round((r.passed / r.appeared) * 1000) / 10 : 0 });
const unshown = ({ key, label, appeared }: Count): ResultGroupRow => ({ key, label, appeared, passed: null, passRatePercent: null });

/**
 * The groups of one table with the small ones' results left out, and as many more as it takes that no small one can be
 * worked out from the total and the rest: the next smallest is hidden too while the hidden ones together are fewer than
 * five, or while what they passed together says what a small one passed (all of them, none of them, or it is alone).
 * `also`: rows of any size that are to be treated as a small one.
 */
export function hideSmall(rows: readonly Count[], also: ReadonlySet<string> = new Set()): ResultGroupRow[] {
  const small = rows.filter((r) => r.appeared < LEAST_IN_GROUP || also.has(r.key));
  const hidden = new Set(small);
  const sum = (of: "appeared" | "passed") => [...hidden].reduce((a, r) => a + r[of], 0);
  const told = () => {
    const [sat, passed] = [sum("appeared"), sum("passed")];
    return small.length > 0 && (sat < LEAST_IN_GROUP || small.some((g) => Math.max(0, passed - (sat - g.appeared)) === Math.min(g.appeared, passed)));
  };
  const open = rows.filter((r) => !hidden.has(r)).sort((a, b) => a.appeared - b.appeared);
  while (told() && open.length > 0) hidden.add(open.shift()!);
  return rows.map((r) => (hidden.has(r) ? unshown(r) : shown(r)));
}
/**
 * WHERE EVERYBODY PASSED, OR NOBODY DID, the line of all of them says it of each: a small group's result is read off the
 * total however many rows are hidden. Then the total goes too, and with it every table that adds up to it.
 */
export const totalTells = (rows: readonly Count[], also: ReadonlySet<string> = new Set()): boolean => {
  const passed = rows.reduce((a, r) => a + r.passed, 0);
  return rows.some((r) => r.appeared < LEAST_IN_GROUP || also.has(r.key)) && (passed === 0 || passed === rows.reduce((a, r) => a + r.appeared, 0));
};
/** Whether a group of fewer than five, by programme, gender or category, is among these students. */
export async function fewAmong(schoolId: string, students: readonly string[]): Promise<boolean> {
  const where = { schoolId, studentMembershipId: { in: [...new Set(students)] } };
  const [seats, records] = await Promise.all([db.studentProgramme.findMany({ where, select: { studentMembershipId: true, programmeId: true } }), db.pupilRecord.findMany({ where, select: { studentMembershipId: true, gender: true, category: true } })]);
  const of = new Map(records.map((r) => [r.studentMembershipId, r]));
  const seat = new Map(seats.map((s) => [s.studentMembershipId, s.programmeId]));
  const keys: ((id: string) => string)[] = [(id) => seat.get(id) ?? "", (id) => genderKey(of.get(id)?.gender), (id) => recordedCategory(of.get(id)?.category) ?? NOT_RECORDED];
  return keys.some((key) => counted([...where.studentMembershipId.in].map((id) => ({ key: key(id), passed: true })), (k) => k, byLabel).some((g) => g.appeared < LEAST_IN_GROUP));
}
const wholeOf = (rows: readonly Count[], label: string): ResultGroupRow => hideSmall([{ key: "ALL", label, appeared: rows.reduce((a, r) => a + r.appeared, 0), passed: rows.reduce((a, r) => a + r.passed, 0) }])[0]!;

type Sitter = { student: string; programmeId: string; semester: number; passed: boolean; /** Passed the old papers of the same form too: only such a student is ranked. */ clean: boolean; runId: string; papers: number; sgpaHundredths: number | null };
type Term = { sitters: Sitter[]; papers: { courseId: string; programmeId: string; grade: string; points: number }[]; rows: Awaited<ReturnType<typeof publishedRows>> };

/** The value met most often; of two met equally often, the one `first` puts first. */
function most<T extends string | number>(xs: readonly T[], first: (a: T, b: T) => number): T {
  const times = new Map<T, number>();
  for (const x of xs) times.set(x, (times.get(x) ?? 0) + 1);
  return [...times].sort((a, b) => b[1] - a[1] || first(a[0], b[0]))[0]![0];
}

async function sittersOf(schoolId: string, termId: string | null): Promise<Term> {
  // publishedRows reads every term where none is named; a college without a term has none.
  const rows = await publishedRows(schoolId, termId ?? "none");
  const { runs, firstRows, satRows, firstTerms } = rows;
  const students = [...new Set(firstTerms.map((x) => x.studentMembershipId))];
  const sessionOf = new Map(runs.map((r) => [r.id, r.session.id]));
  const where = { schoolId, studentMembershipId: { in: students } };
  const [courses, seats, enrolments, barredForms, old] = await Promise.all([
    coursesOf(schoolId, firstRows.map((r) => r.courseId)),
    students.length ? db.studentProgramme.findMany({ where, select: { studentMembershipId: true, programmeId: true } }) : [],
    students.length ? db.programmeEnrolment.findMany({ where, select: { studentMembershipId: true, programmeId: true } }) : [],
    students.length ? db.examForm.findMany({ where: { sessionId: { in: [...sessionOf.values()] }, coursesJson: { contains: "BARRED" } }, select: { sessionId: true, studentMembershipId: true, coursesJson: true } }) : [],
    students.length ? db.backlog.findMany({ where: { ...where, missedJson: { not: null } }, select: { studentMembershipId: true, missedJson: true } }) : [],
  ]);
  const notEntered = new Set([
    ...barredForms.filter((f) => formCourses(f.coursesJson).some((c) => c.kind === "REGULAR" && c.mark === "BARRED")).map((f) => `${f.sessionId}|${f.studentMembershipId}`),
    ...old.flatMap((b) => readMissed(b.missedJson).map((m) => `${m.sessionId}|${b.studentMembershipId}`)),
  ]);
  const seat = new Map(seats.map((x) => [x.studentMembershipId, x.programmeId]));
  const own = new Map<string, Set<string>>();
  for (const x of [...seats, ...enrolments]) own.set(x.studentMembershipId, (own.get(x.studentMembershipId) ?? new Set()).add(x.programmeId));
  const papersOf = new Map<string, typeof firstRows>();
  for (const r of firstRows) {
    const k = `${r.runId}|${r.studentMembershipId}`;
    papersOf.set(k, [...(papersOf.get(k) ?? []), r]);
  }
  const by = new Map<string, Sitter>();
  for (const x of firstTerms) {
    const papers = papersOf.get(`${x.runId}|${x.studentMembershipId}`)!;
    const facts = papers.flatMap((p) => courses.get(p.courseId) ?? []);
    if (facts.length === 0) continue;
    // The programme whose papers were sat, so that a graduate now in the master's stays with the bachelor's; an elective out of
    // another programme moves nobody, and a first year all of whose papers are another programme's goes by the student's seat.
    const mine = facts.filter((f) => own.get(x.studentMembershipId)?.has(f.programmeId));
    const programmeId = mine.length ? most(mine.map((f) => f.programmeId), (a) => (a === seat.get(x.studentMembershipId) ? -1 : 1)) : (seat.get(x.studentMembershipId) ?? most(facts.map((f) => f.programmeId), (a, b) => a.localeCompare(b)));
    const passed = papers.every((p) => p.status === "PASS") && !notEntered.has(`${sessionOf.get(x.runId)}|${x.studentMembershipId}`);
    const sitter: Sitter = { student: x.studentMembershipId, programmeId, semester: most((mine.length ? mine : facts).map((f) => f.semester), (a, b) => b - a), passed, clean: passed && x.status === "PASS", runId: x.runId, papers: papers.length, sgpaHundredths: x.sgpaHundredths };
    // Two main examinations in one term: one student, who passed when everything in both was passed; the average is of the one with more papers.
    const had = by.get(x.studentMembershipId);
    by.set(x.studentMembershipId, had ? { ...(had.papers >= sitter.papers ? had : sitter), passed: had.passed && passed, clean: had.clean && sitter.clean } : sitter);
  }
  const papers = satRows.flatMap((r) => (by.has(r.studentMembershipId) ? [{ courseId: r.courseId, programmeId: by.get(r.studentMembershipId)!.programmeId, grade: r.grade, points: r.pointsTenths }] : []));
  return { sitters: [...by.values()], papers, rows };
}

function counted(sitters: readonly { passed: boolean; key: string }[], label: (key: string) => string, order: (a: Count, b: Count) => number): Count[] {
  const by = new Map<string, Count>();
  for (const s of sitters) {
    const row = by.get(s.key) ?? { key: s.key, label: label(s.key), appeared: 0, passed: 0 };
    row.appeared += 1;
    row.passed += s.passed ? 1 : 0;
    by.set(s.key, row);
  }
  return [...by.values()].sort(order);
}
const byLabel = (a: Count, b: Count) => a.label.localeCompare(b.label);
const inOrder = (keys: readonly string[]) => (a: Count, b: Count) => keys.indexOf(a.key) - keys.indexOf(b.key);

const NOT_RECORDED = "NOT_RECORDED";
const GENDER_KEY: Record<string, TranslationKey> = { F: "placement.genderF", M: "placement.genderM", T: "placement.genderT", [NOT_RECORDED]: "examCell.genderNotOnRecord" };
const genderKey = (g: string | null | undefined) => (g && Object.hasOwn(GENDER_KEY, g) ? g : NOT_RECORDED);
const CATEGORY_ORDER = [...SOCIAL_CATEGORIES, "NT", NOT_RECORDED];

const programmeNames = async (schoolId: string, ids: readonly string[]) => new Map((ids.length ? await db.programme.findMany({ where: { schoolId, id: { in: [...new Set(ids)] } }, select: { id: true, code: true, name: true } }) : []).map((p) => [p.id, `${p.code} · ${p.name}`]));

/**
 * For the quality cell, which is not given the result of a course that fewer than five sat: the programmes whose own row would
 * tell it, as more of their students did not pass everything than have a paper not passed in a course that is shown; with
 * them the next smallest, while the hidden ones together tell it still. `whole`: the total of all programmes tells it too.
 */
function tellsOfFew({ sitters, rows }: Term): { few: Set<string>; programmes: Set<string>; whole: boolean } {
  const sat = new Map<string, number>();
  for (const r of rows.satRows) sat.set(r.courseId, (sat.get(r.courseId) ?? 0) + 1);
  const few = new Set([...sat].filter(([, n]) => n < LEAST_IN_GROUP).map(([course]) => course));
  const by = new Map<string, { key: string; appeared: number; few: boolean; more: number }>();
  const programmeOf = new Map(sitters.map((s) => [s.student, s.programmeId]));
  for (const s of sitters) {
    const row = by.get(s.programmeId) ?? { key: s.programmeId, appeared: 0, few: false, more: 0 };
    by.set(s.programmeId, { ...row, appeared: row.appeared + 1, more: row.more + (s.passed ? 0 : 1) });
  }
  for (const r of rows.firstRows) {
    const row = by.get(programmeOf.get(r.studentMembershipId) ?? "");
    if (row && few.has(r.courseId)) row.few ||= r.status !== "ABSENT";
    else if (row && r.status !== "PASS") row.more -= 1;
  }
  const over = (xs: readonly { more: number }[]) => xs.reduce((n, x) => n + x.more, 0) > 0;
  const hidden = [...by.values()].filter((p) => p.few && p.more > 0);
  const open = [...by.values()].filter((p) => !hidden.includes(p)).sort((a, b) => a.appeared - b.appeared);
  while (hidden.length && open.length && over(hidden)) hidden.push(open.shift()!);
  return { few, programmes: new Set(hidden.map((p) => p.key)), whole: few.size > 0 && over([...by.values()]) };
}

type Asked = { termId: string | null; programmeId?: string };
async function groupsOf(t: Translate, schoolId: string, read: Term, asked: Asked, { groups, small }: { groups: boolean; small: boolean }): Promise<ResultGroups> {
  const { sitters } = read;
  // Of a course not listed for its small class (coursesThatTell), who sat it.
  const unlisted = small || !asked.termId ? new Set<string>() : await coursesThatTell(schoolId, asked.termId, read.rows.satRows);
  const quietStudents = new Set(read.rows.satRows.filter((r) => unlisted.has(r.courseId)).map((r) => r.studentMembershipId));
  const tells = { ...(small ? { few: new Set<string>(), programmes: new Set<string>(), whole: false } : tellsOfFew(read)), quiet: quietStudents };
  const papers = read.papers.filter((p) => !tells.few.has(p.courseId) && !unlisted.has(p.courseId));
  const quiet = (rows: ResultGroupRow[], tell: (key: string) => boolean) => rows.map((r) => (tell(r.key) ? unshown({ ...r, passed: 0 }) : r));
  const term = asked.termId ? await termOf(schoolId, asked.termId) : null;
  const year = term ? Number(term.academicYear.slice(0, 4)) : NaN;
  const [final, records] = await Promise.all([
    Number.isInteger(year) ? resultsOfYears(schoolId, [year]) : [],
    groups && sitters.length ? db.pupilRecord.findMany({ where: { schoolId, studentMembershipId: { in: sitters.map((s) => s.student) } }, select: { studentMembershipId: true, gender: true, category: true } }) : [],
  ]);
  const finalists = final[0]?.finalists ?? [];
  const names = await programmeNames(schoolId, [...sitters, ...finalists].map((s) => s.programmeId));
  const programme = (key: string) => names.get(key) ?? "—";
  const byProgramme = counted(sitters.map((s) => ({ key: s.programmeId, passed: s.passed })), programme, byLabel);
  const finals = counted(finalists.map((s) => ({ key: s.programmeId, passed: s.passed })), programme, byLabel);
  const all = t("examCell.groupAll");
  const of = new Map(records.map((r) => [r.studentMembershipId, r]));
  const byGender = groups ? counted(sitters.map((s) => ({ key: genderKey(of.get(s.student)?.gender), passed: s.passed })), (k) => t(GENDER_KEY[k]!), inOrder(["F", "M", "T", NOT_RECORDED])) : [];
  const byCategory = groups ? counted(sitters.map((s) => ({ key: recordedCategory(of.get(s.student)?.category) ?? NOT_RECORDED, passed: s.passed })), (k) => categoryWords(t, k), inOrder(CATEGORY_ORDER)) : [];
  // Read by the quality cell: a programme all of whose students passed says it of a small class of a course not listed.
  const says = new Set(byProgramme.filter((p) => p.passed === p.appeared && sitters.some((s) => s.programmeId === p.key && tells.quiet.has(s.student))).map((p) => p.key));
  const allTells = tells.whole || totalTells(byProgramme, says) || totalTells(byGender) || totalTells(byCategory);
  const graded = asked.programmeId ? papers.filter((p) => p.programmeId === asked.programmeId) : papers;
  const grades = new Map<string, { papers: number; points: number }>();
  for (const p of graded) grades.set(p.grade, { papers: (grades.get(p.grade)?.papers ?? 0) + 1, points: Math.max(grades.get(p.grade)?.points ?? 0, p.points) });
  const [whole] = quiet([wholeOf(byProgramme, all)], () => allTells) as [ResultGroupRow];
  const byProgrammeShown = hideSmall(byProgramme, says);
  const programmes = quiet(byProgrammeShown, (key) => tells.programmes.has(key) || (allTells && !tells.whole));
  // The grades of a few students would say what the tables do not.
  const few = (asked.programmeId ? byProgrammeShown.find((p) => p.key === asked.programmeId) : wholeOf(byProgramme, all))?.passed === null || (allTells && !tells.whole);
  return {
    all: whole,
    byProgramme: programmes,
    ...(groups
      ? {
          byGender: quiet(hideSmall(byGender), () => allTells),
          byCategory: quiet(hideSmall(byCategory), () => allTells),
        }
      : {}),
    finalYear: finals.length ? { year: term!.academicYear, all: quiet([wholeOf(finals, all)], () => totalTells(finals))[0]!, byProgramme: hideSmall(finals) } : null,
    grades: few ? [] : [...grades].sort((a, b) => b[1].points - a[1].points || a[0].localeCompare(b[0])).map(([grade, g]) => ({ grade, papers: g.papers, percent: Math.round((g.papers / graded.length) * 1000) / 10 })),
  };
}

type Ranked = { rank: number; student: string; value: number };
/** One programme's semester, best average first; equal averages share a place and the next place is left out. By the percentage of marks where every one of them is classed by it. */
async function ranked(schoolId: string, { rows }: Term, sitters: readonly Sitter[]): Promise<{ by: "SGPA" | "PERCENT"; list: Ranked[] }> {
  const clean = sitters.filter((s) => s.clean);
  const percent = new Map<string, number>();
  for (const run of rows.runs) {
    const here = clean.filter((s) => s.runId === run.id);
    if (here.length === 0) continue;
    const ids = new Set(here.map((s) => s.student));
    const marks = await resultsByMarks(schoolId, run.session, here.map((s) => ({ studentMembershipId: s.student, status: "PASS" })), rows.courseRows.filter((r) => r.runId === run.id && ids.has(r.studentMembershipId)));
    for (const [student, m] of marks) if (m.percentMilli !== null) percent.set(student, m.percentMilli);
  }
  const byPercent = clean.length > 0 && clean.every((s) => percent.has(s.student));
  const scored = clean.flatMap((s) => {
    // Hundredths either way, as the list prints them: two averages that read the same share a place.
    const score = byPercent ? Math.round(percent.get(s.student)! / 10) : s.sgpaHundredths;
    return score === null ? [] : [{ student: s.student, score }];
  }).sort((a, b) => b.score - a.score);
  return { by: byPercent ? "PERCENT" : "SGPA", list: scored.map((s) => ({ rank: 1 + scored.findIndex((x) => x.score === s.score), student: s.student, value: s.score / 100 })) };
}
const namesOf = async (ids: readonly string[]) => new Map((ids.length ? await db.membership.findMany({ where: { id: { in: [...ids] } }, select: { id: true, studentCode: true, user: { select: { name: true } } } }) : []).map((m) => [m.id, { name: m.user.name, code: m.studentCode }]));
const semestersOf = (sitters: readonly Sitter[]) => [...new Set(sitters.map((s) => s.semester))].sort((a, b) => a - b);

export const RANKS_PAGE = 50;
async function rankListOf(schoolId: string, term: Term, programmeId: string, asked: { semester?: number; page?: number }): Promise<ResultRankList> {
  const there = term.sitters.filter((s) => s.programmeId === programmeId);
  const semesters = semestersOf(there);
  const semester = asked.semester && semesters.includes(asked.semester) ? asked.semester : (semesters.at(-1) ?? null);
  const mine = there.filter((s) => s.semester === semester);
  const { by, list } = await ranked(schoolId, term, mine);
  const page = Math.min(Math.max(1, asked.page ?? 1), Math.max(1, Math.ceil(list.length / RANKS_PAGE)));
  const people = await namesOf(list.map((r) => r.student));
  const rows = inCodeOrder(list, people).slice((page - 1) * RANKS_PAGE, page * RANKS_PAGE);
  return { programmeId, semester, semesters, by, total: list.length, notRanked: mine.length - list.length, page, pageSize: RANKS_PAGE, rows: rows.map((r) => ({ rank: r.rank, studentMembershipId: r.student, name: people.get(r.student)?.name ?? "—", code: people.get(r.student)?.code ?? null, value: r.value })) };
}
/** Those who share a place stand in the order of their roll numbers, so that two reads give one list. */
const inCodeOrder = (list: readonly Ranked[], people: Awaited<ReturnType<typeof namesOf>>) => [...list].sort((a, b) => a.rank - b.rank || (people.get(a.student)?.code ?? "").localeCompare(people.get(b.student)?.code ?? ""));

/** What the analysis page and its door show beside `examAnalytics`, for the same term. */
export async function resultGroups(ctx: ActiveContext, asked: Asked & { semester?: number; page?: number }): Promise<Pick<ExamAnalytics, "groups" | "rankList">> {
  const who = await analysisReader(ctx);
  const [t, term] = await Promise.all([getT(), sittersOf(who.schoolId, asked.termId)]);
  // A programme of another term, or of nobody's here, narrows nothing.
  const programmeId = term.sitters.some((s) => s.programmeId === asked.programmeId) ? asked.programmeId : undefined;
  const [groups, rankList] = await Promise.all([groupsOf(t, who.schoolId, term, { termId: asked.termId, programmeId }, who), programmeId && who.ranks ? rankListOf(who.schoolId, term, programmeId, asked) : undefined]);
  return { groups, ...(rankList ? { rankList } : {}) };
}

export const GROUPS_FILE_COLUMNS = ["TERM", "TABLE", "GROUP", "APPEARED", "PASSED", "PASS_PERCENT", "PAPERS"] as const;
export const RANKS_FILE_COLUMNS = ["TERM", "PROGRAMME", "SEMESTER", "RANK", "PRN", "ROLL", "NAME", "AVERAGE", "AVERAGE_OF"] as const;
/**
 * The same as a file. GROUPS has the tables of the term under one another: APPEARED counts papers in the tables by
 * course, teacher and division and students in the others, and a figure the page hides reads HIDDEN. RANKS has the rank
 * lists of one programme, or of every one.
 */
export async function analysisCsv(ctx: ActiveContext, asked: { termId?: string; file?: "GROUPS" | "RANKS"; programmeId?: string }): Promise<{ name: string; csv: string }> {
  const who = await analysisReader(ctx);
  const ranks = asked.file === "RANKS";
  if (ranks && !who.ranks) throw new AccessError("access.wrongRoleForThisAction");
  const [t, a] = await Promise.all([getT(), examAnalytics(ctx, asked.termId)]);
  const termName = a.terms.find((x) => x.id === a.termId)?.name ?? "";
  const term = await sittersOf(who.schoolId, a.termId);
  const lines: string[] = [];
  if (ranks) {
    lines.push(csvLine([...RANKS_FILE_COLUMNS]));
    const programmes = asked.programmeId ? [asked.programmeId] : [...new Set(term.sitters.map((s) => s.programmeId))];
    const [labels, people, ids] = await Promise.all([programmeNames(who.schoolId, programmes), namesOf(term.sitters.map((s) => s.student)), studentIdsOf(who.schoolId, term.sitters.map((s) => s.student))]);
    for (const programmeId of programmes.sort((x, y) => (labels.get(x) ?? "").localeCompare(labels.get(y) ?? ""))) {
      const there = term.sitters.filter((s) => s.programmeId === programmeId);
      for (const semester of semestersOf(there)) {
        const { by, list } = await ranked(who.schoolId, term, there.filter((s) => s.semester === semester));
        for (const r of inCodeOrder(list, people)) lines.push(csvLine([termName, labels.get(programmeId) ?? "", semester, r.rank, ids.get(r.student)?.prn ?? "", people.get(r.student)?.code ?? "", people.get(r.student)?.name ?? "", r.value.toFixed(2), by]));
      }
    }
  } else {
    lines.push(csvLine([...GROUPS_FILE_COLUMNS]));
    const g = await groupsOf(t, who.schoolId, term, { termId: a.termId }, who);
    const table = (name: string, rows: readonly ResultGroupRow[]) => {
      for (const r of rows) lines.push(csvLine([termName, name, r.label, r.appeared, r.passed ?? "HIDDEN", r.passRatePercent ?? "HIDDEN", ""]));
    };
    table("COURSE", a.byCourse);
    table("FACULTY", a.byFaculty);
    table("DIVISION", a.byDivision);
    if (a.smallLeftOut) lines.push(csvLine([termName, "NOT_LISTED", `${a.smallLeftOut} UNDER ${LEAST_IN_GROUP}`, "", "HIDDEN", "HIDDEN", ""]));
    if (a.papersNotCounted) lines.push(csvLine([termName, "NOT_COUNTED", "FACULTY AND DIVISION", a.papersNotCounted, "HIDDEN", "HIDDEN", ""]));
    table("PROGRAMME", [...g.byProgramme, ...(g.all.appeared ? [g.all] : [])]);
    table("GENDER", g.byGender ?? []);
    table("CATEGORY", g.byCategory ?? []);
    if (g.finalYear) table(`FINAL_YEAR ${g.finalYear.year}`, [...g.finalYear.byProgramme, g.finalYear.all]);
    for (const x of g.grades) lines.push(csvLine([termName, "GRADE", x.grade, "", "", "", x.papers]));
  }
  await audit({ schoolId: who.schoolId, actorUserId: who.userId, action: "exam.analysis.export", targetType: "AcademicTerm", targetId: a.termId ?? "", meta: { file: ranks ? "RANKS" : "GROUPS", rows: lines.length - 1 } });
  return { name: csvFileName(ranks ? "rank-lists" : "result-analysis", termName), csv: lines.join("\n") + "\n" };
}
