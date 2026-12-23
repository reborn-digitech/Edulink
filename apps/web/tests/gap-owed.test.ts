/**
 * WHAT IS STILL OWED, UNTIL WHEN, AND WHETHER THE PROGRAMME IS FINISHED (gaps of the college side, 23 December 2026):
 *
 *   the last day of an old paper is the programme's most years from the day of admission, else today's rule
 *   after it the paper is on a form only by the university's written order, which the controller types
 *   a paper whose examination is passed, and which fails only in the college's own marks, has nothing to sit
 *   a scheme that finishes by its courses counts courses, for the degree, the convocation and the leaving papers
 *
 * Scratch ZZ colleges of this suite's own (tag "GapOwed…"), removed afterwards. Tables of marks are shut to colleges
 * until every page that reads them is there: the cases open them here.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { prerenderToNodeStream } from "react-dom/static";
(globalThis as { React?: typeof React }).React = React;

const shut = vi.hoisted(() => ({ open: true }));
vi.mock("@/lib/marks-plan", async (original) => {
  const real = await original<typeof import("@/lib/marks-plan")>();
  return { ...real, get MARKS_PLAN_OPEN() { return shut.open; } };
});
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/student/exams",
  useSearchParams: () => new URLSearchParams(),
}));

import { latePaperAddSchema, marksPlanSchema, type MarksPlan } from "@edulink/contracts";
import { LatePaperCard } from "@/components/exam-cell/late-paper";
import { MyExamsView } from "@/components/exam-cell/mine";
import { ToastProvider } from "@/components/ui/toast";
import { assertProgrammeFinished, completionState } from "@/lib/college-records";
import { decideForm, generateForms, sessionView, submitForm } from "@/lib/exam-cell";
import { addBacklog, addLatePaper, afterView, buildConvocation, issueDocument, latePapers, myExams, programmeCompletion } from "@/lib/exam-cell-after";
import { gradingTableOf, rulesOf } from "@/lib/exam-cell-rules";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { judgeByPlan } from "@/lib/marks-plan";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

const RS = 100;
const t = translator("en");
const made: College[] = [];
type Owed = College & { head: string };

async function college(tag: string, opts: Parameters<typeof makeCollege>[1] = {}): Promise<Owed> {
  const c = await makeCollege(`GapOwed${tag}`, opts);
  made.push(c);
  await db.academicYear.create({ data: { schoolId: c.id, name: "ZZ 2026-27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true } });
  const head = (await db.feeHead.create({ data: { schoolId: c.id, name: "ZZ Examination", code: "EXM", kind: "EXAM" }, select: { id: true } })).id;
  return { ...c, head };
}
afterEach(() => {
  shut.open = true;
  vi.useRealTimers();
});
afterAll(async () => {
  for (const c of made) await c.drop();
  await db.$disconnect();
}, 120_000);

const on = (day: string) => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T06:00:00Z`) });
const admit = (c: College, student: string, day: string | null) => db.pupilRecord.upsert({ where: { studentMembershipId: student }, create: { schoolId: c.id, studentMembershipId: student, admissionDate: day ? new Date(`${day}T00:00:00Z`) : null }, update: { admissionDate: day ? new Date(`${day}T00:00:00Z`) : null } });
const nineYears = (c: College, years: number | null = 9) => db.programme.update({ where: { id: c.programmeId }, data: { maxYears: years } });
async function taking(c: Owed, name: string, o: { status?: string; kind?: string } = {}): Promise<string> {
  return (await db.examSession.create({ data: { schoolId: c.id, name: `${name} ${c.stamp}`, kind: o.kind ?? "SUPPLEMENTARY", termId: c.term, status: o.status ?? "FORMS", feePerCoursePaise: 200 * RS, feePerBacklogPaise: 500 * RS, feeHeadId: c.head }, select: { id: true } })).id;
}
async function oldPaper(c: College, student: string, code: string, failedOn: string, plan: MarksPlan | null = null): Promise<string> {
  const id = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `${code}${c.suffix}`, name: `ZZ ${code}`, semester: 1, creditsL: 4, marksPlan: plan ? JSON.stringify(plan) : null }, select: { id: true } })).id;
  await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: student, courseId: id, status: "OPEN", firstFailedAt: new Date(`${failedOn}T06:00:00Z`), firstFailedSessionId: "zz-gap-owed-before", attempts: 1 } });
  return id;
}
const formOf = (sessionId: string, student: string) => db.examForm.findUnique({ where: { sessionId_studentMembershipId: { sessionId, studentMembershipId: student } } });
type Paper = { courseId: string; kind: string; mark?: string; paise?: number; order?: { number: string; day: string } };
const papersOn = async (sessionId: string, student: string): Promise<Paper[]> => JSON.parse((await formOf(sessionId, student))?.coursesJson ?? "[]") as Paper[];
const onForm = async (sessionId: string, student: string) => (await papersOn(sessionId, student)).map((p) => p.courseId);
const backlogsOf = async (c: College, student: string) => (await afterView(c.ctx("ctrl"))).backlogs.filter((b) => b.studentMembershipId === student);
const demandsOf = (student: string) => db.feeDemand.findMany({ where: { studentMembershipId: student }, orderBy: { createdAt: "asc" }, select: { id: true, status: true, netPaise: true } });
async function html(node: React.ReactNode): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)));
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8").replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
}
const ORDER = { number: "ZZ/Exam/41", day: "2035-09-01" };

describe("the last day of an old paper", () => {
  let c: Owed;
  const old = { early: "", late: "", undated: "" };
  beforeAll(async () => {
    c = await college("Days", { students: 2 });
    await nineYears(c);
    await admit(c, c.students[0]!, "2026-08-17");
    await admit(c, c.students[1]!, null);
    old.early = await oldPaper(c, c.students[0]!, "OLDA", "2027-09-20");
    old.late = await oldPaper(c, c.students[0]!, "OLDB", "2030-09-15");
    old.undated = await oldPaper(c, c.students[1]!, "OLDC", "2027-09-20");
  }, 60_000);

  it("admitted on 17 August 2026 with nine years: both papers are on the form on 17 August 2035 and off it the day after", async () => {
    on("2035-08-17");
    const s = await taking(c, "ZZ Last day");
    await generateForms(c.ctx("ctrl"), s);
    expect((await onForm(s, c.students[0]!)).sort()).toEqual([old.early, old.late].sort());
    on("2035-08-18");
    const next = await taking(c, "ZZ Day after");
    await generateForms(c.ctx("ctrl"), next);
    expect(await formOf(next, c.students[0]!)).toBeNull();
    // The draft of the day before lets go of them too, and until it does is not sent with them.
    expect(await refusalOf(submitForm(c.ctx("s1"), (await formOf(s, c.students[0]!))!.id))).toMatchObject({ key: "examCell.refusePaperLapsed", status: 409 });
    await generateForms(c.ctx("ctrl"), s);
    expect(await onForm(s, c.students[0]!)).toEqual([]);
  });

  it("no day of admission on record: seven years from the first failure, as today", async () => {
    on("2034-09-20");
    const s = await taking(c, "ZZ Seven");
    await generateForms(c.ctx("ctrl"), s);
    expect(await onForm(s, c.students[1]!)).toEqual([old.undated]);
    on("2034-09-21");
    const next = await taking(c, "ZZ Seven after");
    await generateForms(c.ctx("ctrl"), next);
    expect(await onForm(next, c.students[1]!)).toEqual([]);
    expect(await onForm(next, c.students[0]!)).toHaveLength(2);
    // Past the seven years alone, a paper on a form prepared in time stays on it, as before.
    await generateForms(c.ctx("ctrl"), s);
    expect(await onForm(s, c.students[1]!)).toEqual([old.undated]);
  });

  it("the lists, the student's page and the student's own door say the same day", async () => {
    on("2035-08-10");
    const s = await taking(c, "ZZ Week before");
    const days = async () => (await backlogsOf(c, c.students[0]!)).map((r) => [r.status, r.lastDay]);
    expect(await days()).toEqual([["OPEN", "2035-08-17"], ["OPEN", "2035-08-17"]]);
    await addBacklog(c.ctx("s1"), { sessionId: s, courseId: old.early });
    const offered = (await myExams(c.ctx("s1"))).forms.find((f) => f.sessionId === s)!;
    expect(offered.oldPapers!.map((o) => [o.lastDay, o.mayLapse])).toEqual([["2035-08-17", true], ["2035-08-17", true]]);
    expect(await refusalOf(addBacklog(c.ctx("s1"), { sessionId: s, courseId: old.early, leave: true }))).toMatchObject({ key: "examCell.refuseLeaveUnconfirmed", vars: { course: expect.stringContaining("OLDA"), day: "17/08/2035" } });
    on("2035-08-18");
    expect(await days()).toEqual([["LAPSED", "2035-08-17"], ["LAPSED", "2035-08-17"]]);
    expect(await refusalOf(addBacklog(c.ctx("s1"), { sessionId: s, courseId: old.late }))).toMatchObject({ key: "examCell.refuseBacklogLapsed", vars: { day: "2035-08-17" } });
    expect((await myExams(c.ctx("s1"))).forms.find((f) => f.sessionId === s)!.oldPapers).toEqual([]);
    expect((await afterView(c.ctx("ctrl"))).backlogsByProgramme).toBe(true);
  });

  it("a programme with no most years on record keeps seven years from the failure, and says so", async () => {
    await nineYears(c, null);
    on("2035-08-18");
    const s = await taking(c, "ZZ No years");
    await generateForms(c.ctx("ctrl"), s);
    expect(await onForm(s, c.students[0]!)).toEqual([old.late]);
    expect((await backlogsOf(c, c.students[0]!)).map((r) => r.lastDay).sort()).toEqual(["2034-09-20", "2037-09-15"]);
    expect(await afterView(c.ctx("ctrl"))).not.toHaveProperty("backlogsByProgramme");
    await nineYears(c);
  });
});

describe("an old paper after its last day, by the university's written order", () => {
  let c: Owed;
  let other: Owed;
  let session = "";
  const paper = { a: "", b: "", c: "", inTime: "" };
  beforeAll(async () => {
    c = await college("Late", { students: 4 });
    other = await college("Else", { students: 1 });
    await nineYears(c);
    for (const s of c.students.slice(0, 3)) await admit(c, s, "2026-08-17");
    // The fourth joined a year later, so is still in time.
    await db.studentProgramme.updateMany({ where: { schoolId: c.id, studentMembershipId: c.students[3]! }, data: { entryYear: 2027 } });
    await admit(c, c.students[3]!, "2027-08-17");
    paper.a = await oldPaper(c, c.students[0]!, "LATA", "2028-01-10");
    paper.b = await oldPaper(c, c.students[1]!, "LATB", "2028-01-10");
    paper.c = await oldPaper(c, c.students[2]!, "LATC", "2028-01-10");
    paper.inTime = await oldPaper(c, c.students[3]!, "INTM", "2030-01-10");
    session = await taking(c, "ZZ October 2035");
  }, 60_000);
  const add = (who: Parameters<College["ctx"]>[0], n: number, courseId: string, order = ORDER, s = session) => addLatePaper(c.ctx(who), s, { studentMembershipId: c.students[n]!, courseId, order });

  it("while tables of marks are shut there is no card and no such door", async () => {
    on("2035-10-01");
    shut.open = false;
    expect(await refusalOf(add("ctrl", 0, paper.a))).toMatchObject({ key: "access.thatContentNoLongerExists" });
    expect(await latePapers(c.ctx("ctrl"), session)).toBeNull();
    expect(LatePaperCard({ t, session: await sessionView(c.ctx("ctrl"), session), late: null, back: "/" })).toBeNull();
  });

  it("only this college's controller, for its own student's open paper, before the forms are locked", async () => {
    on("2035-10-01");
    for (const who of ["s1", "principal"] as const) await expect(add(who, 0, paper.a)).rejects.toMatchObject({ name: "AccessError" });
    await expect(addLatePaper(c.ctx("ctrl", "ADMIN"), session, { studentMembershipId: c.students[0]!, courseId: paper.a, order: ORDER })).rejects.toMatchObject({ name: "AccessError" });
    await expect(addLatePaper(other.ctx("ctrl"), session, { studentMembershipId: c.students[0]!, courseId: paper.a, order: ORDER })).rejects.toMatchObject({ key: "access.thatContentNoLongerExists" });
    const theirs = await taking(other, "ZZ Theirs");
    await expect(addLatePaper(other.ctx("ctrl"), theirs, { studentMembershipId: c.students[0]!, courseId: paper.a, order: ORDER })).rejects.toMatchObject({ key: "access.thatContentNoLongerExists" });
    await expect(add("ctrl", 0, paper.b)).rejects.toMatchObject({ key: "access.thatContentNoLongerExists" });
    const conduct = await taking(c, "ZZ Locked", { status: "CONDUCT" });
    expect(await refusalOf(add("ctrl", 0, paper.a, ORDER, conduct))).toMatchObject({ key: "examCell.refuseSessionLocked", status: 409 });
    expect(await latePapers(c.ctx("ctrl"), conduct)).toBeNull();
    expect(await formOf(session, c.students[0]!)).toBeNull();
  });

  it("the order needs a number and a day not yet to come, and a paper still in time needs no order", async () => {
    on("2035-10-01");
    expect(await refusalOf(add("ctrl", 0, paper.a, { number: "ZZ 1", day: "2035-10-02" }))).toMatchObject({ key: "examCell.refuseOrderDay", status: 422 });
    expect(await refusalOf(add("ctrl", 0, paper.a, { number: "ZZ 1", day: "2035-02-30" }))).toMatchObject({ key: "examCell.refuseOrderDay", status: 422 });
    expect(latePaperAddSchema.safeParse({ studentMembershipId: c.students[0], courseId: paper.a, order: { number: " ", day: "2035-09-01" } }).success).toBe(false);
    expect(await refusalOf(add("ctrl", 3, paper.inTime))).toMatchObject({ key: "examCell.refuseNotLate", vars: { course: expect.stringContaining("INTM"), day: "17/08/2036" } });
  });

  it("the card lists the late papers alone; one put on stands on the form with its order, though the forms are prepared again", async () => {
    on("2035-10-01");
    const late = (await latePapers(c.ctx("ctrl"), session))!;
    expect(late.total).toBe(3);
    expect(late.rows.map((r) => [r.courseId, r.lastDay, r.order])).toEqual([[paper.a, "2035-08-17", null], [paper.b, "2035-08-17", null], [paper.c, "2035-08-17", null]]);
    // Neither may write twice, nor both be lost: two presses at once, and the forms prepared at the same time.
    const both = await Promise.allSettled([add("ctrl", 0, paper.a), add("ctrl", 0, paper.a), generateForms(c.ctx("ctrl"), session)]);
    expect(both.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
    await generateForms(c.ctx("ctrl"), session);
    expect(await papersOn(session, c.students[0]!)).toEqual([{ courseId: paper.a, kind: "BACKLOG", order: ORDER }]);
    expect(await db.notification.count({ where: { userId: c.user.s1!, titleKey: "examCell.notifyLatePaper" } })).toBe(1);
    // Typed again as it should be: the order is put right, and the student is not told twice.
    await add("ctrl", 0, paper.a, { ...ORDER, number: "ZZ/Exam/42" });
    expect((await papersOn(session, c.students[0]!))[0]!.order!.number).toBe("ZZ/Exam/42");
    expect(await db.notification.count({ where: { userId: c.user.s1!, titleKey: "examCell.notifyLatePaper" } })).toBe(1);

    const view = await sessionView(c.ctx("ctrl"), session);
    const card = await html(LatePaperCard({ t, session: view, late: (await latePapers(c.ctx("ctrl"), session))!, back: "/exam-cell" }));
    expect(card).toContain(`by the university's order ZZ/Exam/42 of 01/09/2035`);
    expect(card).toContain("on the form by order ZZ/Exam/42");
    expect(card).toContain("Day of the order");
    expect(await html(MyExamsView({ data: await myExams(c.ctx("s1")), t, locale: "en", back: "/student/exams", title: "ZZ" }))).toContain("by the university's order ZZ/Exam/42 of 01/09/2035");
  });

  it("the student sends it at the old paper's rate, and can neither leave it nor put another on without an order", async () => {
    on("2035-10-02");
    const f = (await formOf(session, c.students[0]!))!;
    expect(await refusalOf(addBacklog(c.ctx("s1"), { sessionId: session, courseId: paper.a, leave: true, confirm: true }))).toMatchObject({ key: "examCell.refuseBacklogLapsed" });
    expect(await refusalOf(addBacklog(c.ctx("s2"), { sessionId: session, courseId: paper.b }))).toMatchObject({ key: "examCell.refuseBacklogLapsed" });
    await submitForm(c.ctx("s1"), f.id);
    expect((await demandsOf(c.students[0]!)).map((d) => [d.status, d.netPaise])).toEqual([["OPEN", 500 * RS]]);
    expect((await papersOn(session, c.students[0]!))[0]).toMatchObject({ order: { number: "ZZ/Exam/42" }, paise: 500 * RS });
    // Correcting the order of a paper already sent sends nothing back.
    expect(await add("ctrl", 0, paper.a, ORDER)).toMatchObject({ count: null });
    expect(await formOf(session, c.students[0]!)).toMatchObject({ status: "SUBMITTED" });
    await decideForm(c.ctx("ctrl"), f.id, { approve: true, waiveFee: false });
    expect(await formOf(session, c.students[0]!)).toMatchObject({ status: "APPROVED" });
  });

  it("a form already sent goes back: its unpaid charge is cancelled, a paid one is kept, and only the late paper is asked", async () => {
    on("2035-10-02");
    const extra = [await oldPaper(c, c.students[1]!, "NEWB", "2034-01-10"), await oldPaper(c, c.students[2]!, "NEWC", "2034-01-10")];
    // Newer papers, still in time while no day of admission is on record: the seven years from their failure stand.
    for (const n of [1, 2]) await admit(c, c.students[n]!, null);
    const back = await taking(c, "ZZ Sent");
    for (const [n, who] of [[1, "s2"], [2, "s3"]] as const) {
      await addBacklog(c.ctx(who), { sessionId: back, courseId: extra[n - 1]! });
      await submitForm(c.ctx(who), (await formOf(back, c.students[n]!))!.id);
    }
    const paid = (await demandsOf(c.students[2]!))[0]!;
    await db.feeDemand.update({ where: { id: paid.id }, data: { status: "PAID", paidPaise: paid.netPaise } });
    for (const n of [1, 2]) await admit(c, c.students[n]!, "2026-08-17");
    expect(await add("ctrl", 1, paper.b, ORDER, back)).toMatchObject({ count: 1 });
    expect(await add("ctrl", 2, paper.c, ORDER, back)).toMatchObject({ count: 1 });
    const f = (await formOf(back, c.students[1]!))!;
    expect(f).toMatchObject({ status: "REFUSED" });
    expect(f.refusalReason).toContain("order ZZ/Exam/41 of 01/09/2035");
    expect((await demandsOf(c.students[1]!)).map((d) => d.status)).toEqual(["CANCELLED"]);
    expect((await demandsOf(c.students[2]!)).map((d) => d.status)).toEqual(["PAID"]);
    for (const n of [1, 2]) await admit(c, c.students[n]!, null);
    for (const [n, who] of [[1, "s2"], [2, "s3"]] as const) await submitForm(c.ctx(who), (await formOf(back, c.students[n]!))!.id);
    expect((await demandsOf(c.students[1]!)).map((d) => [d.status, d.netPaise])).toEqual([["CANCELLED", 500 * RS], ["OPEN", 1000 * RS]]);
    expect((await demandsOf(c.students[2]!)).map((d) => [d.status, d.netPaise])).toEqual([["PAID", 500 * RS], ["OPEN", 500 * RS]]);
    for (const n of [1, 2]) await admit(c, c.students[n]!, "2026-08-17");
  });

  it("one of the term's own papers takes no order", async () => {
    on("2035-10-02");
    const s = await taking(c, "ZZ Own", { kind: "REGULAR" });
    await db.examForm.create({ data: { schoolId: c.id, sessionId: s, studentMembershipId: c.students[1]!, coursesJson: JSON.stringify([{ courseId: paper.b, kind: "REGULAR" }]) } });
    expect(await refusalOf(add("ctrl", 1, paper.b, ORDER, s))).toMatchObject({ key: "examCell.refuseLateOwnPaper", status: 409 });
    expect((await latePapers(c.ctx("ctrl"), s))!.rows.map((r) => r.courseId)).not.toContain(paper.b);
  });

  it("prepared again with the term's own papers beside it, the form keeps the ordered one; a student who has left takes none", async () => {
    on("2035-10-02");
    const s = await taking(c, "ZZ Beside", { kind: "REGULAR" });
    await add("ctrl", 0, paper.a, ORDER, s);
    await db.courseRegistration.create({ data: { schoolId: c.id, termId: c.term, offeringId: c.o1, studentMembershipId: c.students[0]!, kind: "CORE", status: "REGISTERED" } });
    for (let n = 0; n < 2; n += 1) {
      await generateForms(c.ctx("ctrl"), s);
      expect(await papersOn(s, c.students[0]!)).toEqual([{ courseId: c.c1, kind: "REGULAR" }, { courseId: paper.a, kind: "BACKLOG", order: ORDER }]);
    }
    await db.membership.update({ where: { id: c.students[1]! }, data: { status: "LEFT" } });
    expect((await latePapers(c.ctx("ctrl"), s))!.rows.map((r) => r.courseId)).not.toContain(paper.b);
    expect(await refusalOf(add("ctrl", 1, paper.b, ORDER, s))).toMatchObject({ key: "access.thatContentNoLongerExists" });
    await db.membership.update({ where: { id: c.students[1]! }, data: { status: "ACTIVE" } });
  });
});

type PartOf = [key: string, givenBy: "COLLEGE" | "EXAMINATION", max: number, min: number | null, head: string | null, kind: "WRITTEN" | "PRACTICAL" | "TERM_WORK"];
const planOf = (parts: PartOf[], heads: { key: string; name: string; minPercent: number }[], minPercent: number | null): MarksPlan => marksPlanSchema.parse({ parts: parts.map(([key, givenBy, max, min, head, kind]) => ({ key, name: `ZZ ${key}`, short: key, kind, head, givenBy, max, minPercent: min })), heads, minPercent, resit: "PARTS" });
const DIPLOMA = planOf([["FATH", "COLLEGE", 30, null, "T", "WRITTEN"], ["SATH", "EXAMINATION", 70, null, "T", "WRITTEN"], ["SLA", "COLLEGE", 25, 40, null, "TERM_WORK"]], [{ key: "T", name: "ZZ Theory", minPercent: 40 }], null);
const GRADES = gradingTableOf(JSON.stringify([{ grade: "A", points: 8, minPercent: 40 }, { grade: "F", points: 0, minPercent: 0 }]));
const RULES = rulesOf(JSON.stringify({ minPercentPerCourse: 40, atktLimit: 2, totalCredits: 120, internalMax: 30, externalMax: 70 }));

describe("a paper whose examination is passed and which fails only in the college's own marks", () => {
  let c: Owed;
  let before = "";
  const paper = { inside: "", part: "", barred: "", plain: "" };
  /** A published result by the table, on 10 June 2026. */
  async function result(courseId: string, student: string, marks: Record<string, number>): Promise<void> {
    const v = judgeByPlan(DIPLOMA, Object.fromEntries(Object.entries(marks).map(([k, n]) => [k, { milli: n * 1000, absent: false, graceMilli: 0, carriedFrom: null }])), RULES, GRADES);
    const run = await db.resultRun.findFirst({ where: { sessionId: before }, select: { id: true } }) ?? (await db.resultRun.create({ data: { schoolId: c.id, sessionId: before, number: 1, status: "PUBLISHED", computedAt: new Date("2026-06-10T05:00:00Z"), computedByUserId: c.user.ctrl!, publishedAt: new Date("2026-06-10T06:00:00Z") }, select: { id: true } }));
    await db.courseResult.create({ data: { schoolId: c.id, runId: run.id, studentMembershipId: student, courseId, creditsTenths: 40, internalMilli: v.internalMilli, externalMilli: v.externalMilli, graceMilli: 0, totalMilli: v.totalMilli, maxMilli: v.maxMilli, grade: v.grade, pointsTenths: v.pointsTenths, status: v.passed ? "PASS" : "FAIL", partsJson: JSON.stringify(v.parts) } });
  }
  const lock = async (courseId: string, student: string, sla: number, day: string) => {
    const offeringId = (await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId }, select: { id: true } })).id;
    await db.internalLock.create({ data: { schoolId: c.id, offeringId, termId: c.term, outOf: 55, lockedAt: new Date(`${day}T05:00:00Z`), lockedByUserId: c.user.ctrl!, totalsJson: JSON.stringify([{ studentMembershipId: student, totalHundredths: (20 + sla) * 100, parts: { FATH: 2000, SLA: sla * 100 } }]) } });
  };
  beforeAll(async () => {
    c = await college("Inside", { students: 2 });
    before = await c.session("ZZ Summer", { status: "PUBLISHED", students: [], kind: "SUPPLEMENTARY" });
    const [s1, s2] = c.students as [string, string];
    paper.inside = await oldPaper(c, s1, "INSD", "2026-06-10", DIPLOMA);
    paper.part = await oldPaper(c, s2, "PART", "2026-06-10", DIPLOMA);
    paper.barred = await oldPaper(c, s2, "BARD", "2026-06-10", DIPLOMA);
    paper.plain = await oldPaper(c, s2, "PLAN", "2026-06-10");
    await result(paper.inside, s1, { FATH: 20, SATH: 50, SLA: 8 });
    await result(paper.part, s2, { FATH: 10, SATH: 15, SLA: 20 });
  }, 60_000);

  it("is left off the forms, and one with a part to sit, one barred with no result, and one with no table stay on", async () => {
    on("2026-12-23");
    const s = await taking(c, "ZZ Winter");
    await generateForms(c.ctx("ctrl"), s);
    expect(await formOf(s, c.students[0]!)).toBeNull();
    expect((await onForm(s, c.students[1]!)).sort()).toEqual([paper.part, paper.barred, paper.plain].sort());
    // The student's own door: the same refusals, and the barred paper still taken.
    for (const leave of [false, true]) expect(await refusalOf(addBacklog(c.ctx("s1"), { sessionId: s, courseId: paper.inside, leave, confirm: true }))).toMatchObject({ key: "examCell.refuseWaitsForMarks", status: 409 });
    await addBacklog(c.ctx("s2"), { sessionId: s, courseId: paper.barred });
  });

  it("stays owed and says that it waits, on the desk's list and the student's page", async () => {
    on("2026-12-23");
    const rows = (await afterView(c.ctx("ctrl"))).backlogs;
    expect(rows.find((r) => r.courseId === paper.inside)).toMatchObject({ status: "OPEN", waitsForMarks: true });
    for (const id of [paper.part, paper.barred, paper.plain]) expect(rows.find((r) => r.courseId === id)).not.toHaveProperty("waitsForMarks");
    const mine = await myExams(c.ctx("s1"));
    expect(mine.forms.flatMap((f) => f.oldPapers)).toEqual([]);
    expect(await html(MyExamsView({ data: mine, t, locale: "en", back: "/student/exams", title: "ZZ" }))).toContain("no paper to sit, waits for new marks from the college");
  });

  it("is not offered on a form still to be sent; a course of college marks alone, barred with no result, is still put on", async () => {
    on("2026-12-23");
    const work = await oldPaper(c, c.students[1]!, "WORK", "2026-06-10", planOf([["TW", "COLLEGE", 50, 40, null, "TERM_WORK"]], [], null));
    const s = await taking(c, "ZZ Offered");
    await generateForms(c.ctx("ctrl"), s);
    expect(await onForm(s, c.students[1]!)).toContain(work);
    await db.examForm.create({ data: { schoolId: c.id, sessionId: s, studentMembershipId: c.students[0]!, coursesJson: "[]" } });
    expect((await myExams(c.ctx("s1"))).forms.find((f) => f.sessionId === s)).toMatchObject({ oldPapers: [], backlogsToAdd: [] });
  });

  it("no order puts it on after its last day either", async () => {
    on("2033-06-11");
    const s = await taking(c, "ZZ Late inside");
    expect(await refusalOf(addLatePaper(c.ctx("ctrl"), s, { studentMembershipId: c.students[0]!, courseId: paper.inside, order: { number: "ZZ 9", day: "2033-06-10" } }))).toMatchObject({ key: "examCell.refuseLateNothing", status: 409 });
    expect((await latePapers(c.ctx("ctrl"), s))!.rows.map((r) => r.courseId)).not.toContain(paper.inside);
  });

  it("a form prepared before the examination was passed is neither sent nor approved with it, and lets it go", async () => {
    on("2026-12-23");
    const s = await taking(c, "ZZ Draft");
    const course = JSON.stringify([{ courseId: paper.inside, kind: "BACKLOG" }]);
    const f = await db.examForm.create({ data: { schoolId: c.id, sessionId: s, studentMembershipId: c.students[0]!, coursesJson: course }, select: { id: true } });
    expect(await refusalOf(submitForm(c.ctx("s1"), f.id))).toMatchObject({ key: "examCell.refuseNothingToSit", status: 409 });
    await db.examForm.update({ where: { id: f.id }, data: { status: "SUBMITTED" } });
    expect(await refusalOf(decideForm(c.ctx("ctrl"), f.id, { approve: true, waiveFee: false }))).toMatchObject({ key: "examCell.refuseNothingToSit", status: 409 });
    await decideForm(c.ctx("ctrl"), f.id, { approve: false, waiveFee: false, reason: "ZZ nothing to sit" });
    await generateForms(c.ctx("ctrl"), s);
    expect(await onForm(s, c.students[0]!)).toEqual([]);
  });

  it("once the college locks new marks it is on the forms again", async () => {
    on("2026-12-23");
    await lock(paper.inside, c.students[0]!, 8, "2026-05-01");
    const s = await taking(c, "ZZ New marks");
    await generateForms(c.ctx("ctrl"), s);
    expect(await formOf(s, c.students[0]!)).toBeNull();
    await lock(paper.inside, c.students[0]!, 15, "2026-12-20");
    await generateForms(c.ctx("ctrl"), s);
    expect(await onForm(s, c.students[0]!)).toEqual([paper.inside]);
    expect((await backlogsOf(c, c.students[0]!))[0]).not.toHaveProperty("waitsForMarks");
  });
});

describe("a programme finished by its courses", () => {
  let c: Owed;
  let elective = "";
  const rules = async (more: Record<string, unknown>) => {
    const s = await db.scheme.findUniqueOrThrow({ where: { id: c.schemeId }, select: { passingRules: true } });
    await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: JSON.stringify({ ...(JSON.parse(s.passingRules) as object), ...more }) } });
  };
  async function passed(courseIds: string[], day: string): Promise<void> {
    const session = await c.session(`ZZ ${day}`, { status: "PUBLISHED", students: [] });
    await db.resultRun.create({ data: { schoolId: c.id, sessionId: session, number: 1, status: "PUBLISHED", computedAt: new Date(`${day}T05:00:00Z`), computedByUserId: c.user.ctrl!, publishedAt: new Date(`${day}T06:00:00Z`), terms: { create: { schoolId: c.id, termId: c.term, studentMembershipId: c.students[0]!, sgpaHundredths: 800, creditsAttemptedTenths: 30 * courseIds.length, creditsEarnedTenths: 30 * courseIds.length, status: "PASS" } }, courses: { create: courseIds.map((courseId) => ({ schoolId: c.id, studentMembershipId: c.students[0]!, courseId, creditsTenths: 30, internalMilli: 20_000, externalMilli: 50_000, graceMilli: 0, totalMilli: 70_000, maxMilli: 100_000, grade: "A", pointsTenths: 80, status: "PASS" })) } } });
  }
  beforeAll(async () => {
    c = await college("Courses", { students: 1, autonomous: true, totalCredits: 400 });
    elective = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `ELEC${c.suffix}`, name: "ZZ Elective", semester: 1, kind: "ELECTIVE", creditsL: 3 }, select: { id: true } })).id;
    const offeringId = (await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId: elective }, select: { id: true } })).id;
    await db.courseRegistration.create({ data: { schoolId: c.id, termId: c.term, offeringId, studentMembershipId: c.students[0]!, kind: "ELECTIVE", status: "REGISTERED" } });
    // One dropped again is not asked for.
    const dropped = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `DROP${c.suffix}`, name: "ZZ Dropped", semester: 1, kind: "ELECTIVE", creditsL: 3 }, select: { id: true } })).id;
    const left = (await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId: dropped }, select: { id: true } })).id;
    await db.courseRegistration.create({ data: { schoolId: c.id, termId: c.term, offeringId: left, studentMembershipId: c.students[0]!, kind: "ELECTIVE", status: "DROPPED" } });
    await passed([c.c1, c.c2], "2026-06-10");
  }, 60_000);

  it("by credits, as before: short, and the words name credits", async () => {
    expect(await programmeCompletion(c.id, c.students[0]!)).toMatchObject({ finished: false, earned: 6, needed: 400, courses: null });
    expect(await refusalOf(issueDocument(c.ctx("ctrl"), { kind: "DEGREE", studentMembershipId: c.students[0]! }))).toMatchObject({ key: "examCell.refuseDegreeCredits" });
  });

  it("by courses: an elective registered for and not passed is still owed, at all three desks and in their words", async () => {
    await rules({ finishBy: "COURSES" });
    expect(await programmeCompletion(c.id, c.students[0]!)).toMatchObject({ finished: false, courses: { passed: 2, needed: 3 } });
    expect(await refusalOf(issueDocument(c.ctx("ctrl"), { kind: "DEGREE", studentMembershipId: c.students[0]! }))).toMatchObject({ key: "examCell.refuseDegreeCourses", status: 409, vars: { passed: 2, needed: 3 } });
    await buildConvocation(c.ctx("ctrl"), { year: 2026, finalize: false });
    expect(JSON.parse((await db.convocation.findUniqueOrThrow({ where: { schoolId_year: { schoolId: c.id, year: 2026 } } })).listJson)).toEqual([]);
    const state = await completionState(c.id, c.students[0]!, "PROVISIONAL");
    expect(state).toMatchObject({ courses: { passed: 2, needed: 3 } });
    const word = (await refusalOf(assertProgrammeFinished(c.id, c.students[0]!, "COURSE_COMPLETION"))).key;
    expect(["certificates.refuseNotFinishedCourses", "certificates.refuseEarlierTermsCourses"]).toContain(word);
  });

  it("the elective passed, the programme is finished with its credits far short; an open old paper holds it", async () => {
    await passed([elective], "2026-11-20");
    expect(await programmeCompletion(c.id, c.students[0]!)).toMatchObject({ finished: true, earned: 9, needed: 400, courses: { passed: 3, needed: 3 } });
    expect(await completionState(c.id, c.students[0]!, "PROVISIONAL")).toEqual({ state: "FINE" });
    const extra = await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: c.students[0]!, courseId: elective, status: "OPEN", firstFailedAt: new Date(), firstFailedSessionId: "zz", attempts: 1 }, select: { id: true } });
    expect(await programmeCompletion(c.id, c.students[0]!)).toMatchObject({ finished: false });
    await db.backlog.delete({ where: { id: extra.id } });
    await buildConvocation(c.ctx("ctrl"), { year: 2026, finalize: false });
    expect(JSON.parse((await db.convocation.findUniqueOrThrow({ where: { schoolId_year: { schoolId: c.id, year: 2026 } } })).listJson)).toHaveLength(1);
    expect(await issueDocument(c.ctx("ctrl"), { kind: "DEGREE", studentMembershipId: c.students[0]! })).toMatchObject({ ok: true });
  });
});
