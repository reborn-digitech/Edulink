/**
 * A COLLEGE'S RESULTS AND THE PAPERS PRINTED FROM THEM (gaps of the college side, 22 December 2026):
 *
 *   EXTRA-X02  a corrected result moved the whole class's year of passing to the day of the correction
 *   EXAM-05    the grade card after a repeat examination held the repeated paper alone, and left out internship credits
 *   EXAM-03    a provisional or completion certificate could be issued after one passed semester
 *   EXTRA-X11  a repeat examination's result took the place of the main one on the website and the heads' pages
 *   EXTRA-X06  a paper passed on revaluation stayed on the repeat session's form, and staying away failed it again
 *
 * Scratch ZZ colleges of this suite's own (tag "GapResults…"), removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { correctMark, publishRun, runResults } from "@/lib/exam-cell-marks";
import { afterView, buildConvocation, gradeCardsForPdf, issueDocument, issueGradeCards, myExams, revokeDocument, type ExamDocumentData } from "@/lib/exam-cell-after";
import { decideForm, generateForms, submitForm } from "@/lib/exam-cell";
import { collegeFacts } from "@/lib/college-records";
import { issueCertificate } from "@/lib/certificates";
import { buildFiling } from "@/lib/iqac-filings";
import { nbaFacts } from "@/lib/council-filings";
import { placementRecords } from "@/lib/placement-record";
import { siteMetrics } from "@/lib/site-metrics";
import { principalCollege } from "@/lib/college-principal";
import { hodHome } from "@/lib/academics-homes";
import { collegePresetsFor } from "@/lib/certificate-rules";
import { renderExamDocumentsPdf } from "@/lib/exam-cell-pdf";
import { translator } from "@/lib/i18n/dictionary";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

const made: College[] = [];
const college = async (tag: string, opts: Parameters<typeof makeCollege>[1] = {}) => {
  const c = await makeCollege(`GapResults${tag}`, opts);
  made.push(c);
  return c;
};

afterAll(async () => {
  for (const c of made) await c.drop();
  await db.$disconnect();
}, 120_000);

/** A course of its own, 30 internal and 70 external as the scheme has it. */
async function course(c: College, code: string, credits: number, semester = 1): Promise<string> {
  return (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `${code}${c.suffix}`, name: `ZZ ${code}`, semester, creditsL: credits }, select: { id: true } })).id;
}

/** A mark with the university's internal figure beside it, so a course needs no lock; null external is an absence. */
async function mark(c: College, sessionId: string, courseId: string, student: string, internal: number, external: number | null): Promise<void> {
  await db.examMark.create({ data: { schoolId: c.id, sessionId, courseId, studentMembershipId: student, internalMilli: internal * 1000, externalMilli: external === null ? null : external * 1000, absent: external === null, matched: true, source: "IMPORT", version: 1, enteredByUserId: c.user.ctrl! } });
}

/** Computed and published; `on` is the day the publication is set to, by the row. */
async function publish(c: College, sessionId: string, on?: string, corrected?: string): Promise<string> {
  const run = await runResults(c.ctx("ctrl"), sessionId, corrected);
  await publishRun(c.ctx(corrected ? "principal" : "ctrl"), sessionId, run.id!);
  if (on) await db.resultRun.update({ where: { id: run.id! }, data: { publishedAt: new Date(`${on}T06:00:00Z`) } });
  return run.id!;
}

const paper = async (id: string) => JSON.parse((await db.examDocument.findUniqueOrThrow({ where: { id }, select: { dataJson: true } })).dataJson) as ExamDocumentData;
const convocationList = async (c: College, year: number) => (await db.convocation.findUniqueOrThrow({ where: { schoolId_year: { schoolId: c.id, year } }, select: { listJson: true } })).listJson;

describe("EXTRA-X02: a corrected result keeps the year the result first came out", () => {
  let c: College;
  let session = "";
  beforeAll(async () => {
    c = await college("Year", { autonomous: true, totalCredits: 7 });
    session = await c.session("ZZ Final");
    for (const s of c.students) for (const k of [c.c1, c.c2]) await c.mark(session, k, s, 50_000);
    await publish(c, session, "2026-12-20");
    // One classmate's mark changes on revaluation; the corrected result is published on 10 January 2027.
    await correctMark(c.ctx("ctrl"), session, { courseId: c.c2, studentMembershipId: c.students[1]!, marks: 60, absent: false, reason: "ZZ re-totalled" });
    await publish(c, session, "2027-01-10", "ZZ a classmate's correction");
  });

  it("the degree of every classmate says 2026", async () => {
    for (const s of c.students) {
      const issued = await issueDocument(c.ctx("ctrl"), { kind: "DEGREE", studentMembershipId: s });
      expect((await paper(issued.id!)).yearOfPassing).toBe(2026);
    }
  });

  it("the convocation list of 2026 takes in the class, and that of 2027 nobody", async () => {
    await buildConvocation(c.ctx("ctrl"), { year: 2027, finalize: false });
    expect(JSON.parse(await convocationList(c, 2027))).toEqual([]);
    await buildConvocation(c.ctx("ctrl"), { year: 2026, finalize: false });
    expect(JSON.parse(await convocationList(c, 2026))).toHaveLength(3);
  });

  it("the leaving certificates say 2026", async () => {
    expect((await collegeFacts(c.id, c.students[0]!))?.yearOfPassing).toBe("2026");
  });

  it("the yearly reports keep the result in the year it first came out", async () => {
    const d = await college("Report", {});
    const s = await d.session("ZZ May");
    for (const st of d.students) for (const k of [d.c1, d.c2]) await d.mark(s, k, st, 50_000);
    await publish(d, s, "2026-05-20");
    await correctMark(d.ctx("ctrl"), s, { courseId: d.c2, studentMembershipId: d.students[1]!, marks: 60, absent: false, reason: "ZZ re-totalled" });
    await publish(d, s, "2026-07-10", "ZZ a classmate's correction");
    // The return counts the final year alone, in the academic year of the term (NAAC-05): the two papers stand in the last semester for it.
    await db.academicTerm.update({ where: { id: d.term }, data: { academicYear: "2025-26" } });
    await db.course.updateMany({ where: { schoolId: d.id, id: { in: [d.c1, d.c2] } }, data: { semester: 6 } });
    const figures = async (year: number) => (await buildFiling(d.id, "AFFILIATION_RETURN", year, null)).figures as Record<string, number>;
    expect(await figures(2025)).toMatchObject({ appeared: 3, passed: 3 });
    expect(await figures(2026)).not.toHaveProperty("appeared");
    await db.course.updateMany({ where: { schoolId: d.id, id: { in: [d.c1, d.c2] } }, data: { semester: 1 } });
    // The engineering accreditation report's performance index, for the entrants of 2025: a first-year result, not a second-year one.
    await db.studentProgramme.updateMany({ where: { schoolId: d.id }, data: { entryYear: 2025 } });
    await db.programme.update({ where: { id: d.programmeId }, data: { stream: "ENGINEERING" } });
    const dept = await db.department.findFirstOrThrow({ where: { schoolId: d.id }, select: { id: true } });
    expect((await nbaFacts(d.id, dept.id, 2025)).y1.appeared).toBe(3);
    expect((await nbaFacts(d.id, dept.id, 2026)).y2.appeared).toBe(0);
  });
});

describe("EXAM-05: the grade card is the whole term's", () => {
  let c: College;
  let main = "";
  let repeat = "";
  const five: string[] = [];
  beforeAll(async () => {
    c = await college("Card");
    for (const k of ["ZGA", "ZGB", "ZGC", "ZGD", "ZGE"]) five.push(await course(c, k, 4));
    const [s1, s2] = c.students;
    main = await c.session("ZZ Winter", { students: [s1!, s2!], courses: five.map((courseId) => ({ courseId, kind: "REGULAR" as const })) });
    // 25 + 50 of 100 is 8 points; s1 fails the fifth paper on 10 of 70.
    for (const s of [s1!, s2!]) for (const [i, k] of five.entries()) await mark(c, main, k, s, 25, i === 4 && s === s1 ? 10 : 50);
    await publish(c, main, "2026-06-10");
    repeat = await c.session("ZZ Repeat", { kind: "SUPPLEMENTARY", students: [s1!], courses: [{ courseId: five[4]!, kind: "BACKLOG" }] });
    // 14 + 28 of 100 is 4 points.
    await mark(c, repeat, five[4]!, s1!, 14, 28);
    await publish(c, repeat, "2026-08-10");
  });

  it("after a repeat examination it lists all five papers, with the term's average 7.20", async () => {
    const issued = await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: c.students[0]! });
    const card = await paper(issued.id!);
    expect(card.terms).toHaveLength(1);
    expect(card.terms[0]!.courses.map((k) => k.points)).toEqual([8, 8, 8, 8, 4]);
    expect(card.terms[0]!.sgpa).toBe(7.2);
    expect(card.terms[0]!.credits).toBe(20);
    expect(card.terms[0]!.status).toBe("PASS");
    expect(card.terms[0]!.sessionName).toContain("ZZ Winter");
    expect(card.terms[0]!.courses[4]!.fromSession).toContain("ZZ Repeat");
    // The paper names the result it is of, so the class list below finds it.
    expect(await db.examDocument.findUniqueOrThrow({ where: { id: issued.id! }, select: { sessionId: true } })).toEqual({ sessionId: main });
  });

  it("an earlier term's card can be issued by naming the term, and a term the student has no result in is refused", async () => {
    const next = await course(c, "ZGN", 4, 2);
    const second = await c.session("ZZ Summer", { students: [c.students[0]!], courses: [{ courseId: next, kind: "REGULAR" }] });
    await mark(c, second, next, c.students[0]!, 25, 50);
    await publish(c, second, "2026-12-01");
    const latest = await paper((await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: c.students[0]! })).id!);
    expect(latest.terms[0]!.sessionName).toContain("ZZ Summer");
    const first = await paper((await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: c.students[0]!, sessionId: main })).id!);
    expect(first.terms[0]!.sessionName).toContain("ZZ Winter");
    expect(first.terms[0]!.courses).toHaveLength(5);
    expect(await refusalOf(issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: c.students[1]!, sessionId: second }))).toMatchObject({ key: "examCell.refuseNoResult" });
    // The desk's choice is the main sessions with a published result, newest first.
    expect((await afterView(c.ctx("ctrl"))).resultSessions?.map((s) => s.id)).toEqual([second, main]);
  });

  it("the credits printed at the foot of a grade card and a transcript count a credited internship", async () => {
    const s2 = c.students[1]!;
    await db.internship.create({ data: { schoolId: c.id, studentMembershipId: s2, companyName: "ZZ Gap Works", kind: "INDUSTRY", fromKey: "2026-05-01", toKey: "2026-06-30", hours: 240, windowSemester: 2, supervisorName: "ZZ Supervisor", status: "CREDITED", credits: 3, creditedAt: new Date() } });
    for (const kind of ["GRADE_CARD", "TRANSCRIPT"] as const) {
      const p = await paper((await issueDocument(c.ctx("ctrl"), { kind, studentMembershipId: s2 })).id!);
      expect(p.creditsEarned).toBe(23);
      expect(p.internshipCredits).toBe(3);
    }
    expect((await myExams(c.ctx("s2"))).creditsEarned).toBe(23);
  });

  it("a whole class's cards are issued once and printed in one file", async () => {
    const klass = await db.class.create({ data: { schoolId: c.id, name: `ZZ Gap class ${c.stamp}`, joinCode: `ZGK${c.suffix}` }, select: { id: true } });
    const divisionId = (await db.division.create({ data: { schoolId: c.id, classId: klass.id, programmeId: c.programmeId, yearOfStudy: 1, academicYear: "2026-27" }, select: { id: true } })).id;
    // The third student has no result in it, so the class prints two.
    await db.studentProgramme.updateMany({ where: { schoolId: c.id }, data: { divisionId } });
    await db.examDocument.deleteMany({ where: { schoolId: c.id } });
    expect((await afterView(c.ctx("ctrl"))).classes).toEqual([{ id: divisionId, name: `ZZ Gap class ${c.stamp}` }]);
    expect(await refusalOf(gradeCardsForPdf(c.ctx("principal"), { sessionId: main, divisionId }))).toMatchObject({ key: "examCell.refuseNoCards" });
    expect((await issueGradeCards(c.ctx("ctrl"), { sessionId: main, divisionId })).count).toBe(2);
    expect((await issueGradeCards(c.ctx("ctrl"), { sessionId: main, divisionId })).count).toBe(0);
    const file = await gradeCardsForPdf(c.ctx("principal"), { sessionId: main, divisionId });
    expect(file.cards.map((k) => k.row.studentMembershipId)).toEqual(c.students.slice(0, 2));
    expect(file.cards[0]!.data.terms[0]!.sgpa).toBe(7.2);
    const bytes = await renderExamDocumentsPdf(file.cards, translator("en"), "http://localhost");
    expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    // Two people pressing at the same moment issue one card each, not two.
    await db.examDocument.deleteMany({ where: { schoolId: c.id } });
    const both = await Promise.all([issueGradeCards(c.ctx("ctrl"), { sessionId: main, divisionId }), issueGradeCards(c.ctx("ctrl2"), { sessionId: main, divisionId })]);
    expect(both[0].count! + both[1].count!).toBe(2);
    expect(await db.examDocument.count({ where: { schoolId: c.id } })).toBe(2);
    file.cards = (await gradeCardsForPdf(c.ctx("principal"), { sessionId: main, divisionId })).cards;
    // A withdrawn card is neither printed nor in the way of a new one.
    await revokeDocument(c.ctx("ctrl"), file.cards[1]!.row.id, { reason: "ZZ issued by mistake" });
    expect((await gradeCardsForPdf(c.ctx("principal"), { sessionId: main, divisionId })).cards).toHaveLength(1);
    expect((await issueGradeCards(c.ctx("ctrl"), { sessionId: main, divisionId })).count).toBe(1);
    // A mark of the second student is corrected: theirs alone is issued again, as the first one's card still says the same.
    await correctMark(c.ctx("ctrl"), main, { courseId: five[0]!, studentMembershipId: c.students[1]!, marks: 60, absent: false, reason: "ZZ re-totalled" });
    await publish(c, main, undefined, "ZZ a classmate's correction");
    expect((await issueGradeCards(c.ctx("ctrl"), { sessionId: main, divisionId })).count).toBe(1);
    // Another college's class is not found, and a student may not ask for a class.
    expect(await refusalOf(gradeCardsForPdf(c.ctx("s1"), { sessionId: main, divisionId }))).toMatchObject({ key: "access.wrongRoleForThisAction" });
  });
});

describe("EXAM-03: provisional and completion certificates wait for the programme", () => {
  let c: College;
  const templates: Record<string, string> = {};
  const issue = (kind: string, student: string) => issueCertificate(c.ctx("principal"), { templateId: templates[kind]!, studentMembershipId: student, ...(kind === "MIGRATION" ? { ragging: "NOT_PUNISHED", behaviour: "NOT_SHOWN" } : {}) } as never);
  const shown = async (id: string) => JSON.parse((await db.issuedCertificate.findUniqueOrThrow({ where: { id }, select: { dataJson: true } })).dataJson) as Record<string, string | null>;
  beforeAll(async () => {
    c = await college("Papers");
    await db.academicYear.create({ data: { schoolId: c.id, name: "2026–27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31"), isCurrent: true } });
    for (const t of collegePresetsFor("en")) {
      templates[t.kind] = (await db.certificateTemplate.create({ data: { schoolId: c.id, kind: t.kind, name: t.name, locale: "en", title: t.title, intro: t.intro, rowsJson: JSON.stringify(t.rows), outro: t.outro, layoutJson: JSON.stringify(t.layout), serialPrefix: t.serialPrefix, active: true, createdByUserId: c.user.principal! }, select: { id: true } })).id;
    }
    // Semester 1: 20 of the programme's 120 credits, average 8.00.
    const papers = await Promise.all(["ZPA", "ZPB", "ZPC", "ZPD", "ZPE"].map((k) => course(c, k, 4)));
    const s1 = await c.session("ZZ Semester 1", { students: c.students, courses: papers.map((courseId) => ({ courseId, kind: "REGULAR" as const })) });
    for (const s of c.students) for (const k of papers) await mark(c, s1, k, s, 25, 50);
    await publish(c, s1, "2027-01-10");
  });

  it("after semester 1 alone both are refused, and a migration certificate prints no year of passing and no result", async () => {
    const s = c.students[0]!;
    for (const kind of ["PROVISIONAL", "COURSE_COMPLETION"]) expect(await refusalOf(issue(kind, s))).toMatchObject({ key: "certificates.refuseNotFinished", vars: { earned: 20, needed: 120 } });
    const migration = await shown((await issue("MIGRATION", s)).id);
    expect(migration["college.yearOfPassing"]).toBeNull();
    expect(migration["college.result"]).toBeNull();
    expect((await issue("BONAFIDE", s)).serial).toContain("BC/");
  });

  it("with an open backlog both are refused; once it is cleared they print the final result and the year it came out", async () => {
    const s = c.students[0]!;
    const big = await course(c, "ZPX", 96, 6);
    const last = await course(c, "ZPY", 4, 6);
    const final = await c.session("ZZ Final", { students: [s], courses: [big, last].map((courseId) => ({ courseId, kind: "REGULAR" as const })) });
    await mark(c, final, big, s, 25, 50);
    await mark(c, final, last, s, 25, 10);
    await publish(c, final, "2027-06-20");
    expect(await refusalOf(issue("PROVISIONAL", s))).toMatchObject({ key: "certificates.refuseOpenPapers", vars: { count: 1 } });
    const repeat = await c.session("ZZ Repeat", { kind: "SUPPLEMENTARY", students: [s], courses: [{ courseId: last, kind: "BACKLOG" }] });
    await mark(c, repeat, last, s, 25, 50);
    await publish(c, repeat, "2027-08-20");
    for (const kind of ["PROVISIONAL", "COURSE_COMPLETION", "MIGRATION"]) {
      const printed = await shown((await issue(kind, s)).id);
      expect(printed["college.yearOfPassing"]).toBe("2027");
      // The programme's average of 8.00 is a distinction; the repeat session alone gave only the word for a pass.
      expect(printed["college.result"]).toMatch(/distinction/i);
    }
  });

  it("a college without the exams part issues as before, its year and result blank", async () => {
    await db.schoolModule.deleteMany({ where: { schoolId: c.id, module: "EXAMS" } });
    try {
      const printed = await shown((await issue("PROVISIONAL", c.students[1]!)).id);
      expect(printed["college.yearOfPassing"]).toBeNull();
    } finally {
      await db.schoolModule.create({ data: { schoolId: c.id, module: "EXAMS" } });
    }
  });
});

/** A session's result written as publishing leaves it: `passed` of the students pass the one course, the rest fail it. */
async function resultOf(c: College, name: string, o: { termId?: string; kind?: "SUPPLEMENTARY"; courseId: string; students: string[]; passed: number; on: string[] }): Promise<void> {
  const sessionId = (await db.examSession.create({ data: { schoolId: c.id, name: `${name} ${c.stamp}`, kind: o.kind ?? "REGULAR", termId: o.termId ?? c.term, status: "PUBLISHED" }, select: { id: true } })).id;
  // One run for each day named: the last is the present one, those before it superseded by a correction.
  for (const [n, on] of o.on.entries()) {
    const summary = { students: o.students.length, passed: o.passed, atkt: o.students.length - o.passed, failed: 0 };
    const run = await db.resultRun.create({ data: { schoolId: c.id, sessionId, number: n + 1, status: n === o.on.length - 1 ? "PUBLISHED" : "SUPERSEDED", computedByUserId: c.user.ctrl!, publishedAt: new Date(`${on}T06:00:00Z`), summaryJson: JSON.stringify(summary) }, select: { id: true } });
    const base = o.students.map((studentMembershipId, i) => ({ studentMembershipId, pass: i < o.passed }));
    await db.courseResult.createMany({ data: base.map((b) => ({ schoolId: c.id, runId: run.id, studentMembershipId: b.studentMembershipId, courseId: o.courseId, creditsTenths: 40, totalMilli: b.pass ? 75_000 : 35_000, maxMilli: 100_000, grade: b.pass ? "A" : "F", pointsTenths: b.pass ? 80 : 0, status: b.pass ? "PASS" : "ATKT", kind: o.kind ? "BACKLOG" : "REGULAR" })) });
    await db.termResult.createMany({ data: base.map((b) => ({ schoolId: c.id, runId: run.id, termId: o.termId ?? c.term, studentMembershipId: b.studentMembershipId, sgpaHundredths: b.pass ? 800 : 0, creditsAttemptedTenths: 40, creditsEarnedTenths: b.pass ? 40 : 0, status: b.pass ? "PASS" : "ATKT" })) });
  }
}

describe("EXTRA-X11: the newest main examination is the college's result", () => {
  let c: College;
  beforeAll(async () => {
    c = await college("Rate", { students: 10 });
    const later = (await db.academicTerm.create({ data: { schoolId: c.id, name: `ZZ Even ${c.stamp}`, academicYear: "2026-27", startsOn: "2026-12-01", endsOn: "2027-05-31", registrationOpensOn: "2026-12-01", registrationClosesOn: "2026-12-15" }, select: { id: true } })).id;
    const [k1, k2] = [await course(c, "ZRA", 4, 1), await course(c, "ZRB", 4, 2)];
    // An older term's main examination, corrected in the last week of all; June's, where 9 of 10 pass, 90 per cent.
    await resultOf(c, "ZZ Winter", { courseId: k1, students: c.students, passed: 5, on: ["2027-01-10", "2027-08-20"] });
    await resultOf(c, "ZZ June", { termId: later, courseId: k2, students: c.students, passed: 9, on: ["2027-06-10"] });
    // In August the 5 who failed the older paper sit it again, and 1 passes, 20 per cent.
    await resultOf(c, "ZZ August", { kind: "SUPPLEMENTARY", courseId: k1, students: c.students.slice(5), passed: 1, on: ["2027-08-10"] });
  });

  it("the website still says 90 per cent", async () => {
    const rate = (await siteMetrics(c.id, { board: "", foundedYear: null })).find((n) => n.metric === "PASS_RATE");
    expect(rate?.value).toBe(90);
  });

  it("the principal's page and the department head's home stay on June's term", async () => {
    const p = await principalCollege(c.ctx("principal"));
    expect(p.results.termName).toContain("ZZ Even");
    expect(p.results.byDepartment[0]).toMatchObject({ appeared: 10, passed: 9, repeat: null });
    const head = await db.user.create({ data: { name: "ZZ TACEC hod", email: `zz-tacec-gapresultsrate-hod-${c.stamp}@test.invalid` }, select: { id: true } });
    const m = await db.membership.create({ data: { userId: head.id, schoolId: c.id, role: "HOD", status: "ACTIVE" }, select: { id: true } });
    await db.department.updateMany({ where: { schoolId: c.id }, data: { hodMembershipId: m.id } });
    const home = await hodHome({ ...c.ctx("principal"), membershipId: m.id, role: "HOD" as never, user: { ...c.ctx("principal").user, id: head.id } });
    expect(home.results).toMatchObject({ appeared: 10, passed: 9 });
    expect(home.results?.termName).toContain("ZZ Even");
  });

  it("a repeat examination held in the same term is counted apart", async () => {
    const d = await college("Apart", { students: 10 });
    await resultOf(d, "ZZ June", { courseId: d.c1, students: d.students, passed: 9, on: ["2027-06-10"] });
    await resultOf(d, "ZZ August", { kind: "SUPPLEMENTARY", courseId: d.c1, students: [d.students[9]!], passed: 0, on: ["2027-08-10"] });
    const row = (await principalCollege(d.ctx("principal"))).results.byDepartment[0];
    expect(row).toMatchObject({ appeared: 10, passed: 9, passRatePercent: 90, repeat: { appeared: 1, passed: 0 } });
  });
});

describe("EXTRA-X06: a paper passed on revaluation leaves the repeat session", () => {
  /** The main examination, where s1 fails c1 on 24 of 70; and a repeat session taking forms, 500 rupees a paper. */
  async function setUp(tag: string) {
    const c = await college(tag);
    const year = await db.academicYear.create({ data: { schoolId: c.id, name: "2026–27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31"), isCurrent: true }, select: { id: true } });
    const head = await db.feeHead.create({ data: { schoolId: c.id, code: "EXAM", name: "ZZ Exam", kind: "EXAM" }, select: { id: true } });
    const main = await c.session("ZZ Main");
    for (const s of c.students) for (const k of [c.c1, c.c2]) await c.mark(main, k, s, k === c.c1 && s === c.students[0] ? 14_000 : 50_000);
    await publish(c, main);
    const repeat = await c.session("ZZ Repeat", { kind: "SUPPLEMENTARY", status: "FORMS", students: [] });
    await db.examSession.update({ where: { id: repeat }, data: { feePerBacklogPaise: 50_000, feeHeadId: head.id } });
    return { c, main, repeat, year: year.id, s1: c.students[0]! };
  }
  const formOf = (sessionId: string, studentMembershipId: string) => db.examForm.findUnique({ where: { sessionId_studentMembershipId: { sessionId, studentMembershipId } } });
  const revalued = async (x: Awaited<ReturnType<typeof setUp>>) => {
    await correctMark(x.c.ctx("ctrl"), x.main, { courseId: x.c.c1, studentMembershipId: x.s1, marks: 40, absent: false, reason: "ZZ passed on revaluation" });
    await publish(x.c, x.main, undefined, "ZZ revaluation");
  };

  it("the approved form lets go of the paper and of its unpaid fee, and the student is told", async () => {
    const x = await setUp("Form");
    await generateForms(x.c.ctx("ctrl"), x.repeat);
    const form = (await formOf(x.repeat, x.s1))!;
    await submitForm(x.c.ctx("ctrl"), form.id);
    await decideForm(x.c.ctx("ctrl"), form.id, { approve: true, waiveFee: false });
    const demandId = (await formOf(x.repeat, x.s1))!.feeDemandId!;
    expect((await db.feeDemand.findUniqueOrThrow({ where: { id: demandId } })).netPaise).toBe(50_000);
    await revalued(x);
    const after = (await formOf(x.repeat, x.s1))!;
    expect(after.coursesJson).toBe("[]");
    expect(after.status).toBe("DRAFT");
    expect((await db.feeDemand.findUniqueOrThrow({ where: { id: demandId } })).status).toBe("CANCELLED");
    expect(await db.notification.count({ where: { userId: x.c.user.s1!, titleKey: "examCell.notifyPaperOff" } })).toBe(1);
    expect((await db.backlog.count({ where: { studentMembershipId: x.s1, status: "OPEN" } }))).toBe(0);
  });

  it("a form with another paper keeps it, at that paper's fee", async () => {
    const x = await setUp("Two");
    const other = await course(x.c, "ZXO", 4);
    await db.backlog.create({ data: { schoolId: x.c.id, studentMembershipId: x.s1, courseId: other, firstFailedSessionId: x.main, firstFailedAt: new Date(), lastSessionId: x.main } });
    await generateForms(x.c.ctx("ctrl"), x.repeat);
    const form = (await formOf(x.repeat, x.s1))!;
    await submitForm(x.c.ctx("ctrl"), form.id);
    await revalued(x);
    const after = (await formOf(x.repeat, x.s1))!;
    expect(JSON.parse(after.coursesJson)).toEqual([{ courseId: other, kind: "BACKLOG", paise: 50_000 }]);
    expect(after).toMatchObject({ status: "SUBMITTED", feePaise: 50_000 });
    expect(await db.feeDemand.findUniqueOrThrow({ where: { id: after.feeDemandId! } })).toMatchObject({ netPaise: 50_000, grossPaise: 50_000, status: "OPEN" });
  });

  it("a refused form lets go of it too, as it may be sent again: the paper still owed stays, and an empty one is a draft with no refusal on it", async () => {
    const x = await setUp("Refused");
    await generateForms(x.c.ctx("ctrl"), x.repeat);
    const form = (await formOf(x.repeat, x.s1))!;
    await submitForm(x.c.ctx("ctrl"), form.id);
    await decideForm(x.c.ctx("ctrl"), form.id, { approve: false, waiveFee: false, reason: "ZZ wrong paper" });
    await revalued(x);
    expect(await formOf(x.repeat, x.s1)).toMatchObject({ status: "DRAFT", coursesJson: "[]", refusalReason: null });

    const y = await setUp("RefTwo");
    const other = await course(y.c, "ZXR", 4);
    await db.backlog.create({ data: { schoolId: y.c.id, studentMembershipId: y.s1, courseId: other, firstFailedSessionId: y.main, firstFailedAt: new Date(), lastSessionId: y.main } });
    await generateForms(y.c.ctx("ctrl"), y.repeat);
    const two = (await formOf(y.repeat, y.s1))!;
    await submitForm(y.c.ctx("ctrl"), two.id);
    await decideForm(y.c.ctx("ctrl"), two.id, { approve: false, waiveFee: false, reason: "ZZ wrong paper" });
    await revalued(y);
    const kept = (await formOf(y.repeat, y.s1))!;
    expect(JSON.parse(kept.coursesJson)).toEqual([{ courseId: other, kind: "BACKLOG", paise: 50_000 }]);
    expect(kept).toMatchObject({ status: "REFUSED", refusalReason: "ZZ wrong paper" });
    // Sent again, it asks for the one paper that is left.
    await submitForm(y.c.ctx("ctrl"), two.id);
    const again = (await formOf(y.repeat, y.s1))!;
    expect(again).toMatchObject({ status: "SUBMITTED", feePaise: 50_000 });
    expect(await db.feeDemand.findUniqueOrThrow({ where: { id: again.feeDemandId! } })).toMatchObject({ netPaise: 50_000, status: "OPEN" });
  });

  it("a form prepared before is put right by preparing again, and cannot be sent or approved with the passed paper on it", async () => {
    const x = await setUp("Old");
    await revalued(x);
    // As a form of before the mend stood: the paper is on it, and closed.
    const stale = await db.examForm.create({ data: { schoolId: x.c.id, sessionId: x.repeat, studentMembershipId: x.s1, coursesJson: JSON.stringify([{ courseId: x.c.c1, kind: "BACKLOG" }]) }, select: { id: true } });
    expect(await refusalOf(submitForm(x.c.ctx("ctrl"), stale.id))).toMatchObject({ key: "examCell.refusePaperPassed", status: 409 });
    await db.examForm.update({ where: { id: stale.id }, data: { status: "SUBMITTED" } });
    expect(await refusalOf(decideForm(x.c.ctx("ctrl"), stale.id, { approve: true, waiveFee: false }))).toMatchObject({ key: "examCell.refusePaperPassed", status: 409 });
    await generateForms(x.c.ctx("ctrl"), x.repeat);
    expect(await formOf(x.repeat, x.s1)).toMatchObject({ status: "DRAFT", coursesJson: "[]" });
  });

  it("Ravi's case: hall tickets are out, he stays away, and the paper stays passed", async () => {
    const x = await setUp("Ravi");
    const { c, s1 } = x;
    // The repeat session is already under way when the corrected result comes out, so its form is locked.
    await db.examSession.update({ where: { id: x.repeat }, data: { status: "CONDUCT" } });
    for (const s of [s1, c.students[1]!]) await db.examForm.create({ data: { schoolId: c.id, sessionId: x.repeat, studentMembershipId: s, coursesJson: JSON.stringify([{ courseId: c.c1, kind: "BACKLOG" }]), status: "APPROVED", eligible: true, noDues: true, submittedAt: new Date(), lockedAt: new Date() } });
    // The other student's failure of c1 stands, so the repeat session has a result of its own.
    await db.courseResult.updateMany({ where: { studentMembershipId: c.students[1]!, courseId: c.c1, run: { sessionId: x.main } }, data: { status: "FAIL", grade: "F", pointsTenths: 0 } });
    await db.examMark.updateMany({ where: { sessionId: x.main, courseId: c.c1, studentMembershipId: c.students[1]! }, data: { externalMilli: 14_000 } });
    await revalued(x);
    const before = await myExams(c.ctx("s1"));
    await c.mark(x.repeat, c.c1, s1, null);
    await c.mark(x.repeat, c.c1, c.students[1]!, 50_000);
    await publish(c, x.repeat);
    expect(await db.backlog.count({ where: { studentMembershipId: s1, status: "OPEN" } })).toBe(0);
    const after = await myExams(c.ctx("s1"));
    expect(after.cgpa).toBe(before.cgpa);
    expect(after.creditsEarned).toBe(7);
    expect(after.results).toHaveLength(1);
    // The other student's repeat counted as it always did.
    expect(await db.backlog.findUniqueOrThrow({ where: { studentMembershipId_courseId: { studentMembershipId: c.students[1]!, courseId: c.c1 } }, select: { status: true } })).toEqual({ status: "CLEARED" });
  });

  it("a corrected result that comes out after the repeat result: the pass counts, not the absence", async () => {
    const x = await setUp("Late");
    const { c, s1 } = x;
    await db.examSession.update({ where: { id: x.repeat }, data: { status: "CONDUCT" } });
    await db.examForm.create({ data: { schoolId: c.id, sessionId: x.repeat, studentMembershipId: s1, coursesJson: JSON.stringify([{ courseId: c.c1, kind: "BACKLOG" }]), status: "APPROVED", eligible: true, noDues: true, submittedAt: new Date(), lockedAt: new Date() } });
    await c.mark(x.repeat, c.c1, s1, null);
    await publish(c, x.repeat);
    // The paper is still owed here, so the absence counts, as any later result does.
    expect((await myExams(c.ctx("s1"))).creditsEarned).toBe(4);
    await revalued(x);
    expect(await db.backlog.count({ where: { studentMembershipId: s1, status: "OPEN" } })).toBe(0);
    // 60 of 100 is 7 points over 3 credits, 70 of 100 is 8 over 4: 53 / 7.
    const mine = await myExams(c.ctx("s1"));
    expect(mine).toMatchObject({ creditsEarned: 7, cgpa: 7.57 });
    expect((await placementRecords(c.id, [s1])).get(s1)?.cgpa).toBe(7.57);
    const card = await paper((await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: s1, sessionId: x.main })).id!);
    expect(card.terms[0]!.status).toBe("PASS");
    expect(card.terms[0]!.courses.map((k) => [k.status, k.fromSession])).toEqual([["PASS", undefined], ["PASS", undefined]]);
  });

  it("a repeat result computed before the corrected one came out is computed again, not published", async () => {
    const x = await setUp("Draft");
    const { c, s1 } = x;
    await db.examSession.update({ where: { id: x.repeat }, data: { status: "CONDUCT" } });
    await db.examForm.create({ data: { schoolId: c.id, sessionId: x.repeat, studentMembershipId: s1, coursesJson: JSON.stringify([{ courseId: c.c1, kind: "BACKLOG" }]), status: "APPROVED", eligible: true, noDues: true, submittedAt: new Date(), lockedAt: new Date() } });
    await c.mark(x.repeat, c.c1, s1, null);
    const draft = await runResults(c.ctx("ctrl"), x.repeat);
    await revalued(x);
    expect(await refusalOf(publishRun(c.ctx("ctrl"), x.repeat, draft.id!))).toMatchObject({ key: "examCell.refuseRunStale" });
    expect(await db.backlog.count({ where: { studentMembershipId: s1, status: "OPEN" } })).toBe(0);
  });
});
