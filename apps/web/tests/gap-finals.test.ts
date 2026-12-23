/**
 * THE FINAL YEAR'S RESULTS AND THE PROJECT FIGURE (gaps of the college side, 23 December 2026):
 *
 *   NAAC-05  the pass percentage divided every semester's passes by every semester's results, repeat examinations too;
 *            the days to a result were averaged over every session, and a complaint of marks was counted by paper
 *   NAAC-09  an internship the college refused, or nobody approved, put its student in the project figure
 *
 * and the pass rate on the public website, which counted students who were absent. Scratch ZZ colleges of this suite's
 * own (tag "GapFinals…"), removed afterwards. Y is the academic year now running; P, the year before, is over.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gatherFacts, type GatheredFacts } from "@/lib/iqac-facts";
import { buildFiling, disclosureDocument } from "@/lib/iqac-filings";
import { evaluate } from "@/lib/iqac-rules";
import { siteMetrics } from "@/lib/site-metrics";
import { FILING_TEXT } from "@edulink/contracts";
import { db, makeCollege, type College } from "./ta-college-exam-cell-fixture";

const now = new Date();
const Y = now.getUTCFullYear() - (now.getUTCMonth() < 5 ? 1 : 0);
const P = Y - 1;

const made: College[] = [];
const college = async (tag: string, opts: Parameters<typeof makeCollege>[1] = {}) => {
  const c = await makeCollege(`GapFinals${tag}`, { students: 0, ...opts });
  made.push(c);
  return c;
};
afterAll(async () => {
  for (const c of made) await c.drop();
  await db.$disconnect();
}, 120_000);

/** Students with a seat in the college's three-year programme. */
async function seated(c: College, tag: string, count: number, entryYear: number, programme = { programmeId: c.programmeId, schemeId: c.schemeId }): Promise<string[]> {
  const mail = (n: number) => `zz-tacec-gapfinals-${tag}${n}-${c.stamp}@test.invalid`;
  await db.user.createMany({ data: Array.from({ length: count }, (_, n) => ({ name: `ZZ Gap finals ${tag}${n}`, email: mail(n) })) });
  const users = await db.user.findMany({ where: { email: { in: Array.from({ length: count }, (_, n) => mail(n)) } }, select: { id: true } });
  await db.membership.createMany({ data: users.map((u) => ({ userId: u.id, schoolId: c.id, role: "STUDENT", status: "ACTIVE" })) });
  const members = (await db.membership.findMany({ where: { schoolId: c.id, userId: { in: users.map((u) => u.id) } }, select: { id: true }, orderBy: { id: "asc" } })).map((m) => m.id);
  await db.studentProgramme.createMany({ data: members.map((studentMembershipId) => ({ schoolId: c.id, studentMembershipId, ...programme, entryYear })) });
  return members;
}
/** The scheme's papers, one for each of its six semesters; "ZF6" is the last. */
async function papers(c: College, schemeId = c.schemeId): Promise<string[]> {
  const out: string[] = [];
  for (let semester = 1; semester <= 6; semester += 1) out.push((await db.course.create({ data: { schoolId: c.id, schemeId, code: `ZF${semester}${c.suffix}`, name: `ZZ paper of semester ${semester}`, semester, creditsL: 4 }, select: { id: true } })).id);
  return out;
}
const term = async (c: College, year: number, half: "Odd" | "Even") =>
  (await db.academicTerm.create({ data: { schoolId: c.id, name: `ZZ ${half} ${year} ${c.stamp}`, academicYear: `${year}-${String((year + 1) % 100).padStart(2, "0")}`, startsOn: half === "Odd" ? `${year}-07-01` : `${year + 1}-01-01`, endsOn: half === "Odd" ? `${year}-12-31` : `${year + 1}-05-31`, registrationOpensOn: `${year}-07-01`, registrationClosesOn: `${year}-07-15` }, select: { id: true } })).id;

type Status = "PASS" | "ATKT" | "ABSENT";
type Row = { student: string; courseId: string; status?: Status; kind?: "BACKLOG" };
type Sat = { termId: string; kind?: "SUPPLEMENTARY"; on: string; lastPaper?: string; rows: Row[] };
/** A session with one published run, its rows as the exam cell writes them: a student with a paper not passed has not passed the term. */
async function published(c: College, name: string, o: Sat): Promise<string> {
  const sessionId = (await db.examSession.create({ data: { schoolId: c.id, name: `ZZ ${name} ${c.stamp}`, kind: o.kind ?? "REGULAR", termId: o.termId, status: "PUBLISHED" }, select: { id: true } })).id;
  const students = [...new Set(o.rows.map((r) => r.student))];
  const passed = (s: string) => o.rows.every((r) => r.student !== s || (r.status ?? "PASS") === "PASS");
  const summary = { students: students.length, passed: students.filter(passed).length, atkt: students.filter((s) => !passed(s)).length, failed: 0 };
  const run = await db.resultRun.create({ data: { schoolId: c.id, sessionId, number: 1, status: "PUBLISHED", computedByUserId: c.user.ctrl!, publishedAt: new Date(`${o.on}T06:00:00Z`), summaryJson: JSON.stringify(summary) }, select: { id: true } });
  await db.courseResult.createMany({ data: o.rows.map((r) => ({ schoolId: c.id, runId: run.id, studentMembershipId: r.student, courseId: r.courseId, creditsTenths: 40, totalMilli: 50_000, maxMilli: 100_000, grade: "X", pointsTenths: 50, status: r.status ?? "PASS", kind: r.kind ?? "REGULAR" })) });
  await db.termResult.createMany({ data: students.map((s) => ({ schoolId: c.id, runId: run.id, termId: o.termId, studentMembershipId: s, sgpaHundredths: 500, creditsAttemptedTenths: 40, creditsEarnedTenths: 40, status: passed(s) ? "PASS" : "ATKT" })) });
  if (o.lastPaper) await db.examSchedule.create({ data: { schoolId: c.id, sessionId, courseId: o.rows[0]!.courseId, courseCode: "ZF", courseName: "ZZ last paper", at: new Date(`${o.lastPaper}T05:00:00Z`) } });
  return sessionId;
}
/** One paper sat by these students, the first `passes` of whom pass. */
const sat = (students: string[], courseId: string, passes: number, kind?: "BACKLOG"): Row[] => students.map((student, n) => ({ student, courseId, status: n < passes ? "PASS" : "ATKT", kind }));

const gather = (c: College, from: number, to = from): Promise<GatheredFacts> => gatherFacts(c.id, `${from}-06-01`, `${to + 1}-05-31`, {});

describe("NAAC-05: the pass percentage is of the final-year students, without old papers", () => {
  let c: College;
  beforeAll(async () => {
    c = await college("Pass");
    const p = await papers(c);
    const [final, junior] = [await seated(c, "final", 100, P - 2), await seated(c, "junior", 100, P)];
    const [odd, even] = [await term(c, P, "Odd"), await term(c, P, "Even")];
    // The entry's year: 90 of 100 final-year students pass; 200 results of other semesters with 120 passes; 30 re-sits with 15.
    await published(c, "May finals", { termId: even, on: `${Y}-05-25`, rows: sat(final, p[5]!, 90) });
    await published(c, "December", { termId: odd, on: `${Y}-01-20`, rows: sat(junior, p[0]!, 60) });
    await published(c, "May juniors", { termId: even, on: `${Y}-05-26`, rows: sat(junior, p[1]!, 60) });
    await published(c, "Repeat", { termId: even, kind: "SUPPLEMENTARY", on: `${Y}-05-28`, rows: sat(junior.slice(60, 90), p[0]!, 15, "BACKLOG") });
  }, 120_000);

  it("prints 90 of 100, 90 per cent, not 225 of 330", async () => {
    const { facts, evidence } = await gather(c, P);
    expect([facts.passed, facts.appeared]).toEqual([90, 100]);
    expect(evaluate("PASS_PCT", facts).value).toBe(90);
    // The one run the figure was read from.
    expect(evidence.passed).toHaveLength(1);
  });

  it("the university's return and the public disclosure say the same", async () => {
    const filed = await buildFiling(c.id, "AFFILIATION_RETURN", P, null);
    expect(filed.body).toContain("100 / 90");
    expect(filed.figures).toMatchObject({ appeared: 100, passed: 90 });
    // The disclosure prints the results of the technical council's programmes alone (EXTRA-Q14), so this one is made so.
    await db.programme.update({ where: { id: c.programmeId }, data: { regulator: "AICTE" } });
    const { document } = await disclosureDocument(c.id, P);
    const table = document.sections.find((s) => s.heading === FILING_TEXT.results)!.table!;
    expect(table.rows.at(-1)!.slice(1)).toEqual([100, 90, 90]);
    // The years before it have no result here.
    expect(table.rows[0]!.slice(1)).toEqual([FILING_TEXT.notRecorded, FILING_TEXT.notRecorded, FILING_TEXT.notRecorded]);
  });

  it("one programme's figure can be asked for alone", async () => {
    const { resultsOfYears } = await import("@/lib/final-year-results");
    expect(await resultsOfYears(c.id, [P], [c.programmeId])).toMatchObject([{ year: P, appeared: 100, passed: 90 }]);
    expect(await resultsOfYears(c.id, [P], ["another"])).toMatchObject([{ appeared: 0, passed: 0 }]);
  });
});

describe("NAAC-05: whom the final year holds, and in which year", () => {
  it("a result out in June is of the year that ended; an absent student did not sit; an old paper fails nobody; a barred one does", async () => {
    const c = await college("Whom");
    const p = await papers(c);
    const other = await db.scheme.create({ data: { schoolId: c.id, programmeId: (await db.programme.create({ data: { schoolId: c.id, departmentId: (await db.department.findFirstOrThrow({ where: { schoolId: c.id }, select: { id: true } })).id, code: `ZO${c.suffix}`, name: "ZZ other", level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } })).id, name: "ZZ other scheme", effectiveYear: P }, select: { id: true, programmeId: true } });
    const elective = (await papers(c, other.id))[5]!;
    const [good, oldPaper, away, barred, guest] = await seated(c, "who", 5, P - 2);
    const last = p[5]!;
    const sessionId = await published(c, "Finals", {
      termId: await term(c, P, "Even"),
      on: `${Y}-06-01`,
      rows: [
        { student: good!, courseId: last },
        { student: oldPaper!, courseId: last },
        { student: oldPaper!, courseId: p[0]!, kind: "BACKLOG", status: "ATKT" },
        { student: away!, courseId: last, status: "ABSENT" },
        { student: barred!, courseId: last },
        // A student of an earlier semester with an elective out of another programme's last one.
        { student: guest!, courseId: p[3]! },
        { student: guest!, courseId: elective, status: "ATKT" },
      ],
    });
    await db.examForm.create({ data: { schoolId: c.id, sessionId, studentMembershipId: barred!, status: "APPROVED", coursesJson: JSON.stringify([{ courseId: last, kind: "REGULAR" }, { courseId: p[4]!, kind: "REGULAR", mark: "BARRED" }]) } });
    const { facts } = await gather(c, P);
    expect([facts.passed, facts.appeared]).toEqual([2, 3]);
    const { facts: after } = await gather(c, Y);
    expect([after.passed, after.appeared]).toEqual([null, null]);
  }, 60_000);

  it("a graduate whose seat has moved to the college's next programme stays in the year they finished", async () => {
    const c = await college("Onward");
    const last = (await papers(c))[5]!;
    const students = await seated(c, "ba", 4, P - 2);
    await published(c, "Finals", { termId: await term(c, P, "Even"), on: `${Y}-05-25`, rows: sat(students, last, 3) });
    const { departmentId } = await db.programme.findUniqueOrThrow({ where: { id: c.programmeId }, select: { departmentId: true } });
    const masters = await db.programme.create({ data: { schoolId: c.id, departmentId, code: `ZM${c.suffix}`, name: "ZZ masters", level: "PG", durationYears: 2, regulator: "UGC" }, select: { id: true } });
    const scheme = await db.scheme.create({ data: { schoolId: c.id, programmeId: masters.id, name: "ZZ masters scheme", effectiveYear: Y }, select: { id: true } });
    // A student has one seat, and these have no enrolment on record: they were here before the college joined.
    await db.studentProgramme.updateMany({ where: { schoolId: c.id, studentMembershipId: { in: students.slice(0, 2) } }, data: { programmeId: masters.id, schemeId: scheme.id, entryYear: Y } });
    const { facts } = await gather(c, P);
    expect([facts.passed, facts.appeared]).toEqual([3, 4]);
  }, 60_000);

  it("an affiliated college adds the years up, an autonomous one gives its latest", async () => {
    for (const [autonomous, expected] of [[false, [13, 20]], [true, [4, 10]]] as const) {
      const c = await college(autonomous ? "Own" : "Aff", { autonomous });
      const last = (await papers(c))[5]!;
      await published(c, "Older", { termId: await term(c, P - 1, "Even"), on: `${P}-05-25`, rows: sat(await seated(c, "old", 10, P - 3), last, 9) });
      await published(c, "Newer", { termId: await term(c, P, "Even"), on: `${Y}-05-25`, rows: sat(await seated(c, "new", 10, P - 2), last, 4) });
      const { facts } = await gather(c, P - 1, Y);
      expect([facts.passed, facts.appeared]).toEqual(expected);
    }
  }, 60_000);

  it("a college with first-year results alone has no figure, and is told which is missing", async () => {
    const c = await college("None");
    const p = await papers(c);
    await published(c, "First year", { termId: await term(c, P, "Odd"), on: `${Y}-01-20`, rows: sat(await seated(c, "one", 4, P), p[0]!, 3) });
    const { facts, reasons } = await gather(c, P);
    expect([facts.passed, facts.appeared, facts.evalGrievances, facts.resultDaysAvg, facts.examAppeared]).toEqual([null, null, null, null, 4]);
    expect(reasons).toMatchObject({ appeared: "module:FINAL_YEAR", passed: "module:FINAL_YEAR", evalGrievances: "module:REVALUATIONS" });
    const filed = await buildFiling(c.id, "AFFILIATION_RETURN", P, null);
    expect(filed.body).not.toContain("0 / 0");
    expect(filed.figures).not.toHaveProperty("appeared");
  }, 60_000);
});

describe("NAAC-05: an autonomous college's days to the result, and the complaints about marks", () => {
  let c: College;
  beforeAll(async () => {
    c = await college("Days", { autonomous: true });
    const p = await papers(c);
    const [odd, even] = [await term(c, P, "Odd"), await term(c, P, "Even")];
    const all = await seated(c, "ten", 10, P - 2);
    // The odd semester's result took 50 days, a repeat examination's 5; the last one of the even semester 20.
    await published(c, "December", { termId: odd, on: `${Y}-01-30`, lastPaper: `${P}-12-11`, rows: [...sat(all, p[4]!, 10), ...sat(all, p[2]!, 10)] });
    const may = await published(c, "May", { termId: even, on: `${Y}-05-25`, lastPaper: `${Y}-05-05`, rows: sat(all, p[5]!, 10) });
    await published(c, "Repeat", { termId: even, kind: "SUPPLEMENTARY", on: `${Y}-05-30`, lastPaper: `${Y}-05-25`, rows: sat(all.slice(0, 2), p[0]!, 2, "BACKLOG") });
    const december = (await db.examSession.findFirstOrThrow({ where: { schoolId: c.id, termId: odd }, select: { id: true } })).id;
    // One student asks for three revaluations in the year, another for a photocopy alone.
    const ask = (sessionId: string, courseId: string, n: number, kind: string) => ({ schoolId: c.id, sessionId, courseId, studentMembershipId: all[n]!, kind });
    await db.revaluation.createMany({ data: [ask(december, p[4]!, 0, "REVAL"), ask(december, p[2]!, 0, "REVAL"), ask(may, p[5]!, 0, "REVAL"), ask(may, p[5]!, 0, "PHOTOCOPY"), ask(may, p[5]!, 1, "PHOTOCOPY")] });
  }, 60_000);

  it("counts the days from the year's last paper to its result", async () => {
    expect((await gather(c, P)).facts.resultDaysAvg).toBe(20);
  });

  it("waits while another programme's papers of that term are still being marked, and not for a session closed without a result", async () => {
    const even = (await db.examSession.findFirstOrThrow({ where: { schoolId: c.id, name: `ZZ May ${c.stamp}` }, select: { termId: true } })).termId;
    const course = await db.course.findFirstOrThrow({ where: { schoolId: c.id, semester: 2 }, select: { id: true, code: true, name: true } });
    const late = await db.examSession.create({ data: { schoolId: c.id, name: `ZZ June ${c.stamp}`, termId: even, status: "ASSESSMENT", schedules: { create: { schoolId: c.id, courseId: course.id, courseCode: course.code, courseName: course.name, at: new Date(`${Y}-06-01T06:00:00Z`) } } }, select: { id: true } });
    expect((await gather(c, P)).facts.resultDaysAvg).toBeNull();
    await db.examSession.update({ where: { id: late.id }, data: { status: "CLOSED" } });
    expect((await gather(c, P)).facts.resultDaysAvg).toBe(20);
    await db.examSession.delete({ where: { id: late.id } });
  });

  it("counts one complaining student among the ten who sat, each once a year", async () => {
    const { facts } = await gather(c, P);
    expect([facts.evalGrievances, facts.examAppeared]).toEqual([1, 10]);
    expect(evaluate("EVAL_GRIEVANCE_PCT", facts).value).toBe(10);
  });
});

describe("the website's pass rate counts those who sat the paper", () => {
  it("leaves out two absent students: 6 of 8 is 75 per cent, not 60", async () => {
    const c = await college("Site");
    const p = await papers(c);
    const all = await seated(c, "site", 10, P);
    const [odd, even] = [await term(c, P, "Odd"), await term(c, P, "Even")];
    await published(c, "December", { termId: odd, on: `${Y}-01-20`, rows: sat(all, p[0]!, 1) });
    await published(c, "May", { termId: even, on: `${Y}-05-25`, rows: sat(all, p[1]!, 6).map((r, n) => (n < 8 ? r : { ...r, status: "ABSENT" as const })) });
    const rate = async () => (await siteMetrics(c.id, { board: "", foundedYear: null })).find((n) => n.metric === "PASS_RATE")?.value;
    expect(await rate()).toBe(75);
    // A repeat examination of the same term, published later, is not the college's result.
    await published(c, "Repeat", { termId: even, kind: "SUPPLEMENTARY", on: `${Y}-05-30`, rows: sat(all.slice(6), p[1]!, 0, "BACKLOG") });
    expect(await rate()).toBe(75);
  }, 60_000);
});

describe("NAAC-09: internships in the project figure", () => {
  const STATES = ["APPROVED", "SUBMITTED", "EVALUATED", "CREDITED"];
  let c: College;
  beforeAll(async () => {
    c = await college("Intern");
    const all = await seated(c, "in", 100, P);
    const row = (year: number, n: number, status: string) => ({ schoolId: c.id, studentMembershipId: all[n]!, companyName: `ZZ ${status} ${n}`, kind: "INDUSTRY", fromKey: `${year}-06-02`, toKey: `${year}-07-15`, hours: 120, windowSemester: 2, supervisorName: "ZZ Guide", status });
    // In each year 20 of the 100 students have one internship on record; 8 of them were refused or never approved.
    for (const year of [P, Y]) await db.internship.createMany({ data: Array.from({ length: 20 }, (_, n) => row(year, n, n < 12 ? STATES[n % 4]! : n < 16 ? "REFUSED" : "PROPOSED")) });
  }, 60_000);

  it("the running year: 12 students of 100, 12 per cent, with 12 proofs", async () => {
    const { facts, evidence } = await gather(c, Y);
    expect([facts.projectStudents, facts.studentsLatest]).toEqual([12, 100]);
    expect(evaluate("PROJECT_WORK_PCT", facts).value).toBe(12);
    expect(evidence.projectStudents).toHaveLength(12);
    expect(evidence.projectStudents!.some((r) => /REFUSED|PROPOSED/.test(r.label))).toBe(false);
  });

  it("a year that is over counts the finished ones alone", async () => {
    const { facts, evidence } = await gather(c, P);
    expect(facts.projectStudents).toBe(6);
    expect(evidence.projectStudents!.map((r) => r.label.split(" ")[1]).sort()).toEqual(["CREDITED", "CREDITED", "CREDITED", "EVALUATED", "EVALUATED", "EVALUATED"]);
  });

  it("field projects count by their heads, stand among the proofs, and wait for their day", async () => {
    const add = (title: string, at: string, participants: number) => db.activity.create({ data: { schoolId: c.id, kind: "FIELD_PROJECT", title, at, participants, createdByUserId: c.user.ctrl! } });
    await add("ZZ village survey", `${Y}-06-01`, 30);
    if (now < new Date(`${Y + 1}-05-30T00:00:00Z`)) await add("ZZ still ahead", `${Y + 1}-05-31`, 40);
    const { facts, evidence } = await gather(c, Y);
    expect(facts.projectStudents).toBe(42);
    expect(evidence.projectStudents!.filter((r) => r.type === "Activity").map((r) => r.label)).toEqual([`ZZ village survey (${Y}-06-01)`]);
  });
});
