/**
 * After results at a course with its own table of marks (24 December 2026): a revaluation asked and decided for its
 * written papers, one fee for one asking, and the grade card, the transcript, the degree and the student's own page
 * with the marks by part. Where a programme gives its classes by the percentage of marks, none is worked out from the
 * average on any paper. A course without a table goes as before, with the tables open to colleges and shut.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActiveContext } from "@/lib/session";

(globalThis as { React?: typeof React }).React = React;
const shut = vi.hoisted(() => ({ open: false }));
const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/marks-plan", async (original) => {
  const real = await original<typeof import("@/lib/marks-plan")>();
  return { ...real, get MARKS_PLAN_OPEN() { return shut.open; } };
});
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.mock("@/lib/api-roles", async (original) => ({ ...(await original<object>()), requireApiRoles: async () => who.ctx }));

import { examAfterSchema, marksPlanSchema, myExamsSchema, revaluationDecideSchema, type GivenBy, type MarksPlan, type PartKind } from "@edulink/contracts";
import { afterView, askRevaluation, buildConvocation, checkExamDocument, decideRevaluation, documentForPdf, issueDocument, myExams, programmeCompletion, type ExamDocumentData } from "@/lib/exam-cell-after";
import { correctMark, publishRun, runResults } from "@/lib/exam-cell-marks";
import { renderExamDocumentPdf } from "@/lib/exam-cell-pdf";
import { readPartMarks } from "@/lib/marks-plan";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { MyExamsView } from "@/components/exam-cell/mine";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

const t = translator("en");
type P = [key: string, name: string, givenBy: GivenBy, max: number, minPercent: number | null, kind?: PartKind];
const IN = "COLLEGE" as const;
const EX = "EXAMINATION" as const;
const planOf = (...parts: P[]): MarksPlan => marksPlanSchema.parse({ parts: parts.map(([key, name, givenBy, max, min, kind = "WRITTEN"]) => ({ key, name, short: key, kind, head: null, givenBy, max, minPercent: min })), heads: [], minPercent: 40, resit: "PARTS" });
/** Pune's 30 and 70 at 40 % in each, with a practical, a viva and a report the examination gives too. */
const PUNE = planOf(["IN", "Tests", IN, 30, 40], ["TH", "Theory paper", EX, 70, 40], ["PR", "Practical", EX, 25, 40, "PRACTICAL"]);
const MANY = planOf(["IN", "Tests", IN, 30, 40], ["P1", "First paper", EX, 50, 40], ["P2", "Second paper", EX, 50, 40], ["VI", "Viva", EX, 25, null, "VIVA"], ["RE", "Report", EX, 25, null, "TERM_WORK"]);
const LAB = planOf(["IN", "Class practical", IN, 25, 40, "PRACTICAL"], ["PR", "Practical", EX, 25, 40, "PRACTICAL"]);
const PAPER = planOf(["IN", "Tests", IN, 30, 40], ["TH", "Theory paper", EX, 70, 40]);
type Marks = Record<string, number | null>;

let c: College;
let other: College;
let n = 0;

async function settled(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(React.Children.toArray(node).map(settled));
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return node;
  if (typeof node.type === "function" && node.type.constructor.name === "AsyncFunction") return settled(await (node.type as (p: unknown) => Promise<React.ReactNode>)(node.props));
  return node.props.children === undefined ? node : { ...node, props: { ...node.props, children: await settled(node.props.children) } };
}
const html = async (page: React.ReactNode) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await settled(page))));
const text = (x: string) => x.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const minePage = async (ctx: ActiveContext) => html(MyExamsView({ data: myExamsSchema.parse(await myExams(ctx)), t, locale: "en", back: "/student/exams", title: "ZZ" }));
async function printed(id: string, ctx: ActiveContext): Promise<string> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(await renderExamDocumentPdf(await documentForPdf(ctx, id), t, "http://localhost")), verbosity: 0 }).promise;
  const pages = await Promise.all(Array.from({ length: doc.numPages }, async (_, i) => (await (await doc.getPage(i + 1)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" ")));
  return pages.join(" ").replace(/\s+/g, " ");
}

/** A course with its own table, and every student's marks from the college. */
async function course(plan: MarksPlan, inside: number): Promise<string> {
  const id = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `ZGV${(n += 1)}${c.suffix}`, name: `ZZ Revalue ${n}`, semester: 1, creditsL: 3, marksPlan: JSON.stringify(plan) }, select: { id: true } })).id;
  const offeringId = (await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId: id }, select: { id: true } })).id;
  await db.internalLock.create({ data: { schoolId: c.id, offeringId, termId: c.term, outOf: plan.parts.find((x) => x.key === "IN")!.max, totalsJson: JSON.stringify(c.students.map((studentMembershipId) => ({ studentMembershipId, totalHundredths: inside * 100, parts: { IN: inside * 100 } }))), lockedByUserId: c.user.ctrl! } });
  return id;
}
/** Both entries of each examination part, agreed; null is an absence. */
async function type(session: string, courseId: string, studentMembershipId: string, marks: Marks) {
  const entry = (m: number | null, byUserId: string) => ({ milli: m === null ? null : m * 1000, absent: m === null, byUserId, at: "2026-12-01T05:00:00.000Z" });
  const partsJson = JSON.stringify(Object.fromEntries(Object.entries(marks).map(([p, m]) => [p, { entry1: entry(m, c.user.ctrl!), entry2: entry(m, c.user.ctrl2!), milli: m === null ? null : m * 1000, absent: m === null, matched: true, graceMilli: 0 }])));
  const got = Object.values(marks).filter((m): m is number => m !== null);
  await db.examMark.create({ data: { schoolId: c.id, sessionId: session, courseId, studentMembershipId, externalMilli: got.length ? got.reduce((a, m) => a + m, 0) * 1000 : null, absent: got.length === 0, matched: true, partsJson, source: "DOUBLE_ENTRY", version: 1, enteredByUserId: c.user.ctrl! } });
}
const out = async (at: College, session: string, reason?: string) => {
  const run = (await runResults(at.ctx("ctrl"), session, reason)).id!;
  await publishRun(at.ctx(reason ? "principal" : "ctrl"), session, run);
  return run;
};
/** A session of these courses for these students, with its results out. */
async function sat(name: string, student: string, papers: { id: string; marks: Marks }[], kind: "REGULAR" | "SUPPLEMENTARY" = "REGULAR"): Promise<string> {
  const session = await c.session(name, { kind, students: [student], courses: papers.map((p) => ({ courseId: p.id, kind: kind === "REGULAR" ? "REGULAR" : "BACKLOG" })) });
  for (const p of papers) await type(session, p.id, student, p.marks);
  await out(c, session);
  return session;
}
const decide = (id: string, input: Parameters<typeof decideRevaluation>[2], ctx = c.ctx("ctrl")) => decideRevaluation(ctx, id, input);
const rowOf = async (id: string) => examAfterSchema.parse(await afterView(c.ctx("ctrl"))).revaluations.find((r) => r.id === id)!;
const latest = async (sessionId: string, courseId: string) => {
  const m = (await db.examMark.findFirst({ where: { sessionId, courseId }, orderBy: { version: "desc" } }))!;
  return { version: m.version, sum: m.externalMilli, parts: Object.fromEntries(Object.entries(readPartMarks(m.partsJson) ?? {}).map(([k, p]) => [k, p.milli])) };
};
const dataOf = async (id: string) => JSON.parse((await db.examDocument.findUniqueOrThrow({ where: { id } })).dataJson) as ExamDocumentData;

beforeAll(async () => {
  [c, other] = await Promise.all([makeCollege("GapRevalue", { students: 9 }), makeCollege("GapRevalueB", { students: 1 })]);
  await db.academicYear.create({ data: { schoolId: c.id, name: "ZZ 2026-27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true } });
}, 120_000);
afterAll(async () => {
  for (const x of [c, other]) if (x) await x.drop();
  await db.$disconnect();
}, 120_000);

describe.each([["open", true, 0], ["shut", false, 1]] as const)("a written paper revalued, with the tables %s to colleges", (word, open, at) => {
  it("goes from 26 to 31: the external sum goes from 46 to 51, the practical stays, and the result follows with the next run", async () => {
    shut.open = open;
    const student = c.students[at]!;
    const me = c.ctx(`s${at + 1}` as "s1");
    const k = await course(PUNE, 14);
    const session = await sat(`ZZ Revalued ${word}`, student, [{ id: k, marks: { TH: 26, PR: 20 } }]);
    const card = (await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: student })).id!;
    const before = await db.examDocument.findUniqueOrThrow({ where: { id: card } });
    const { id } = await askRevaluation(me, { sessionId: session, courseId: k, kind: "REVAL" });
    // The exam cell is shown the written paper with the mark that stands, and not the practical.
    expect((await rowOf(id!)).papers).toEqual([{ partKey: "TH", name: "Theory paper", maxMilli: 70_000, milli: 26_000, newMilli: null }]);
    await decide(id!, { outcome: "CHANGED", papers: [{ partKey: "TH", marks: 31 }] });
    expect(await latest(session, k)).toEqual({ version: 2, sum: 51_000, parts: { TH: 31_000, PR: 20_000 } });
    expect(await rowOf(id!)).toMatchObject({ outcome: "CHANGED", oldExternalMilli: 46_000, newExternalMilli: 51_000, correction: "RUN_DUE", papers: [{ partKey: "TH", milli: 26_000, newMilli: 31_000 }] });
    // The same decision again is the same; another mark is not.
    expect(await decide(id!, { outcome: "CHANGED", papers: [{ partKey: "TH", marks: 31 }] })).toMatchObject({ ok: true });
    expect(await refusalOf(decide(id!, { outcome: "CHANGED", papers: [{ partKey: "TH", marks: 32 }] }))).toMatchObject({ key: "examCell.refuseRevalRedecide" });
    expect((await latest(session, k)).version).toBe(2);
    await out(c, session, "ZZ revalued");
    const mine = myExamsSchema.parse(await myExams(me));
    const now = mine.results[0]!.result.courses[0]!;
    // 14 inside, 31 and 20: 65 of 125.
    expect([now.internalMilli, now.externalMilli, now.totalMilli, now.maxMilli]).toEqual([14_000, 51_000, 65_000, 125_000]);
    expect(now.parts!.map((p) => [p.key, p.milli, p.met])).toEqual([["IN", 14_000, true], ["TH", 31_000, true], ["PR", 20_000, true]]);
    // Which paper changed, and by how much, is the exam cell's until the result is out.
    expect(mine.revaluations[0]).not.toHaveProperty("papers");
    // The card issued before stands as it was printed, and checks as before; the one issued now shows the parts.
    expect(await db.examDocument.findUniqueOrThrow({ where: { id: card } })).toEqual(before);
    expect(await checkExamDocument(c.id, before.code)).toMatchObject({ valid: true, serial: before.serial });
    const again = (await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: student })).id!;
    expect((await dataOf(again)).terms[0]!.courses[0]!.marks).toMatchObject({ totalMilli: 65_000, maxMilli: 125_000, parts: [{ key: "IN" }, { key: "TH", milli: 31_000, maxMilli: 70_000, minPercent: 40, met: true, carriedFrom: null }, { key: "PR", milli: 20_000 }] });
    const paper = await printed(again, me);
    for (const line of ["Total 65 of 125", "Theory paper 31 of 70, passed", "Practical 20 of 25, passed"]) expect(paper).toContain(line);
    expect(await printed(card, me)).toContain("Theory paper 26 of 70, needs 28");
    shut.open = false;
  });
});

describe("what a revaluation refuses", () => {
  it("a practical, a viva, term work, the college's marks, an unknown part, marks out of range, no paper, and a whole mark for several parts; nothing is decided", async () => {
    const student = c.students[2]!;
    const k = await course(MANY, 14);
    const session = await sat("ZZ Many", student, [{ id: k, marks: { P1: 22, P2: 30, VI: 10, RE: 12 } }]);
    const id = (await askRevaluation(c.ctx("s3"), { sessionId: session, courseId: k, kind: "REVAL" })).id!;
    const say = (partKey: string, marks: number) => refusalOf(decide(id, { outcome: "CHANGED", papers: [{ partKey, marks }] }));
    for (const [key, part] of [["VI", "Viva"], ["RE", "Report"]] as const) expect(await say(key, 20)).toMatchObject({ key: "examCell.refuseRevalWritten", vars: { part } });
    expect(await say("IN", 20)).toMatchObject({ key: "examCell.refusePartCollege" });
    expect(await say("ZZ", 20)).toMatchObject({ key: "examCell.refuseFixPartUnknown" });
    expect(await say("P1", 51)).toMatchObject({ key: "examCell.refuseMarksRange", vars: { max: 50 } });
    expect(await say("P1", 22)).toMatchObject({ key: "examCell.refuseRevalSame" });
    expect(await refusalOf(decide(id, { outcome: "CHANGED", papers: [] }))).toMatchObject({ key: "examCell.refuseRevalPaperNeeded" });
    expect(await refusalOf(decide(id, { outcome: "CHANGED", marks: 60 }))).toMatchObject({ key: "examCell.refuseFixPartNeeded" });
    // One good paper beside a viva: neither is written.
    expect(await refusalOf(decide(id, { outcome: "CHANGED", papers: [{ partKey: "P1", marks: 25 }, { partKey: "VI", marks: 11 }] }))).toMatchObject({ key: "examCell.refuseRevalWritten" });
    expect(revaluationDecideSchema.safeParse({ outcome: "CHANGED", papers: [{ partKey: "P1", marks: 25 }, { partKey: "P1", marks: 26 }] }).success).toBe(false);
    expect([(await rowOf(id)).status, (await latest(session, k)).version]).toEqual(["ASKED", 1]);
    // Both papers looked at again, one of them unchanged: only the other moves.
    await decide(id, { outcome: "CHANGED", papers: [{ partKey: "P1", marks: 25.5 }, { partKey: "P2", marks: 30 }] });
    expect(await latest(session, k)).toMatchObject({ version: 2, sum: 77_500, parts: { P1: 25_500, P2: 30_000, VI: 10_000, RE: 12_000 } });
    expect((await rowOf(id)).papers).toMatchObject([{ partKey: "P1", milli: 22_000, newMilli: 25_500 }]);
    expect(await decide(id, { outcome: "CHANGED", papers: [{ partKey: "P1", marks: 25.5 }, { partKey: "P2", marks: 30 }] })).toMatchObject({ ok: true });
    expect(await refusalOf(decide(id, { outcome: "CHANGED", papers: [{ partKey: "P2", marks: 30 }] }))).toMatchObject({ key: "examCell.refuseRevalRedecide" });
  });

  it("a paper the student was absent in, and one carried from an earlier session, which is revalued there", async () => {
    const student = c.students[3]!;
    const me = c.ctx("s4");
    const k = await course(PUNE, 14);
    const may = await sat("ZZ May", student, [{ id: k, marks: { TH: 30, PR: 9 } }]);
    // An open request of May, written as it stood; December then carries the theory.
    const december = await sat("ZZ December", student, [{ id: k, marks: { PR: 12 } }], "SUPPLEMENTARY");
    expect((await myExams(me)).results[0]!.result.courses[0]!.parts!.find((p) => p.key === "TH")!.carriedFrom?.sessionName).toMatch(/^ZZ May/);
    expect(await refusalOf(askRevaluation(me, { sessionId: december, courseId: k, kind: "REVAL" }))).toMatchObject({ key: "examCell.refuseRevalNoPaper", status: 409 });
    const forced = (await db.revaluation.create({ data: { schoolId: c.id, sessionId: december, courseId: k, studentMembershipId: student, kind: "REVAL" }, select: { id: true } })).id;
    expect((await rowOf(forced)).papers).toEqual([]);
    expect(await refusalOf(decide(forced, { outcome: "CHANGED", papers: [{ partKey: "TH", marks: 40 }] }))).toMatchObject({ key: "examCell.refuseFixPartCarried" });
    const own = (await askRevaluation(me, { sessionId: may, courseId: k, kind: "REVAL" })).id!;
    expect((await rowOf(own)).papers).toMatchObject([{ partKey: "TH", milli: 30_000 }]);

    const away = await course(PUNE, 14);
    const missed = await sat("ZZ Away", c.students[4]!, [{ id: away, marks: { TH: null, PR: 20 } }]);
    expect(await refusalOf(askRevaluation(c.ctx("s5"), { sessionId: missed, courseId: away, kind: "REVAL" }))).toMatchObject({ key: "examCell.refuseRevalNoPaper" });
    const absent = (await db.revaluation.create({ data: { schoolId: c.id, sessionId: missed, courseId: away, studentMembershipId: c.students[4]!, kind: "REVAL" }, select: { id: true } })).id;
    expect(await refusalOf(decide(absent, { outcome: "CHANGED", papers: [{ partKey: "TH", marks: 40 }] }))).toMatchObject({ key: "examCell.refuseRevalAbsent", vars: { part: "Theory paper" } });
    expect((await latest(missed, away)).version).toBe(1);
  });

  it("everybody but the college's own controller, and a request that is not there for another college", async () => {
    const student = c.students[5]!;
    const k = await course(PAPER, 14);
    const session = await sat("ZZ Who", student, [{ id: k, marks: { TH: 30 } }]);
    const id = (await askRevaluation(c.ctx("s6"), { sessionId: session, courseId: k, kind: "REVAL" })).id!;
    const input = { outcome: "CHANGED", papers: [{ partKey: "TH", marks: 35 }] } as const;
    for (const role of ["STUDENT", "PRINCIPAL", "FACULTY", "HOD", "PARENT", "ADMIN"]) await expect(decide(id, input, { ...c.ctx(role === "STUDENT" ? "s6" : "principal"), role } as ActiveContext)).rejects.toMatchObject({ key: expect.stringMatching(/^(access|examCell)\./) });
    expect(await refusalOf(decide(id, input, other.ctx("ctrl")))).toMatchObject({ key: "access.thatContentNoLongerExists" });
    // Another student has no result there to ask about, and a student of another college finds no session.
    expect(await refusalOf(askRevaluation(c.ctx("s7"), { sessionId: session, courseId: k, kind: "REVAL" }))).toMatchObject({ key: "examCell.refuseNoResult" });
    expect(await refusalOf(askRevaluation(other.ctx("s1"), { sessionId: session, courseId: k, kind: "REVAL" }))).toMatchObject({ key: "access.thatContentNoLongerExists" });
    expect(await refusalOf(askRevaluation({ ...c.ctx("s6"), role: "PARENT" } as ActiveContext, { sessionId: session, courseId: k, kind: "PHOTOCOPY" }))).toMatchObject({ key: "access.wrongRoleForThisAction" });
    expect([(await rowOf(id)).status, (await latest(session, k)).version]).toEqual(["ASKED", 1]);
    // An older phone sends one mark: taken, as the course has one examination part. Two controllers at once decide once.
    const both = await Promise.all([decide(id, { outcome: "CHANGED", marks: 35 }), decide(id, { outcome: "CHANGED", marks: 35 }, c.ctx("ctrl2"))]);
    expect(both.every((r) => r.ok)).toBe(true);
    expect(await latest(session, k)).toMatchObject({ version: 2, sum: 35_000 });
    expect(await db.auditLog.count({ where: { schoolId: c.id, targetId: id, action: "exam.revaluation.decide" } })).toBe(1);
  });

  it("two controllers with two different marks: one stands, and the other is told", async () => {
    const student = c.students[6]!;
    const k = await course(PAPER, 14);
    const session = await sat("ZZ Two", student, [{ id: k, marks: { TH: 30 } }]);
    const id = (await askRevaluation(c.ctx("s7"), { sessionId: session, courseId: k, kind: "REVAL" })).id!;
    const said = await Promise.allSettled([decide(id, { outcome: "CHANGED", marks: 35 }), decide(id, { outcome: "CHANGED", marks: 36 }, c.ctx("ctrl2"))]);
    expect(said.map((x) => (x.status === "fulfilled" ? "decided" : (x.reason as { key: string }).key)).sort()).toEqual(["decided", "examCell.refuseRevalRedecide"]);
    expect((await latest(session, k)).version).toBe(2);
    // A correction of the practical and a revaluation of the theory at one moment lose neither.
    const two = await course(PUNE, 14);
    const at = await sat("ZZ Both", student, [{ id: two, marks: { TH: 26, PR: 20 } }]);
    const asked = (await askRevaluation(c.ctx("s7"), { sessionId: at, courseId: two, kind: "REVAL" })).id!;
    await Promise.all([decide(asked, { outcome: "CHANGED", papers: [{ partKey: "TH", marks: 31 }] }), correctMark(c.ctx("ctrl2"), at, { courseId: two, studentMembershipId: student, partKey: "PR", marks: 22, absent: false, reason: "ZZ re-totalled" })]);
    expect(await latest(at, two)).toEqual({ version: 3, sum: 53_000, parts: { TH: 31_000, PR: 22_000 } });
  });
});

describe("asking, and its fee", () => {
  it("a course with a practical alone has nothing to revalue, and its photocopy is asked as before", async () => {
    const student = c.students[7]!;
    const me = c.ctx("s8");
    const [lab, plain] = [await course(LAB, 20), c.c1];
    const session = await c.session("ZZ Fee", { students: [student], courses: [{ courseId: lab, kind: "REGULAR" }, { courseId: plain, kind: "REGULAR" }] });
    await type(session, lab, student, { PR: 20 });
    await c.mark(session, plain, student, 40_000);
    const head = (await db.feeHead.create({ data: { schoolId: c.id, name: "ZZ Examination", code: "EXM", kind: "EXAM" }, select: { id: true } })).id;
    await db.examSession.update({ where: { id: session }, data: { feeHeadId: head, revalFeePaise: 50_000, photocopyFeePaise: 20_000 } });
    await out(c, session);
    expect(await refusalOf(askRevaluation(me, { sessionId: session, courseId: lab, kind: "REVAL" }))).toMatchObject({ key: "examCell.refuseRevalNoPaper" });
    expect((await askRevaluation(me, { sessionId: session, courseId: lab, kind: "PHOTOCOPY" })).count).toBe(1);

    // Pressed twice at one moment: one request and one demand, in the college's own language.
    await db.school.update({ where: { id: c.id }, data: { locale: "hi" } });
    const said = await Promise.allSettled([1, 2, 3].map(() => askRevaluation(me, { sessionId: session, courseId: plain, kind: "REVAL" })));
    expect(said.map((x) => (x.status === "fulfilled" ? "asked" : (x.reason as { key: string }).key)).sort()).toEqual(["asked", "examCell.refuseRevalAsked", "examCell.refuseRevalAsked"]);
    const rows = await db.revaluation.findMany({ where: { sessionId: session, courseId: plain } });
    const demands = await db.feeDemand.findMany({ where: { schoolId: c.id, studentMembershipId: student }, orderBy: { grossPaise: "asc" } });
    expect(rows).toHaveLength(1);
    expect(demands.map((d) => [d.grossPaise, d.raisedKey])).toEqual([[20_000, `PHOTOCOPY:${session}:${lab}`], [50_000, `REVAL:${session}:${plain}`]]);
    expect(rows[0]!.feeDemandId).toBe(demands[1]!.id);
    expect(demands[1]!.label).toMatch(/^पुनर्मूल्यांकन शुल्क/);
    await db.school.update({ where: { id: c.id }, data: { locale: "en" } });

    // A course without a table: no papers to choose, one mark, and a part named for it is refused.
    const id = rows[0]!.id;
    expect(await rowOf(id)).not.toHaveProperty("papers");
    expect(await refusalOf(decide(id, { outcome: "CHANGED", papers: [{ partKey: "TH", marks: 45 }] }))).toMatchObject({ key: "examCell.refuseFixPartUnknown" });
    await decide(id, { outcome: "CHANGED", marks: 45 });
    expect(await latest(session, plain)).toEqual({ version: 2, sum: 45_000, parts: {} });
    expect(await decide(id, { outcome: "CHANGED", marks: 45 })).toMatchObject({ ok: true });
    expect(await refusalOf(decide(id, { outcome: "CHANGED", marks: 46 }))).toMatchObject({ key: "examCell.refuseRevalRedecide" });

    // The student's own page: the practical by part, a photocopy of it and no revaluation; the plain course has both.
    const drawn = await minePage(me);
    expect(text(drawn)).toContain("Practical 20 of 25, passed");
    const forms = [...drawn.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]);
    const kinds = (id: string) => forms.filter((f) => f.includes(`value="${id}"`)).flatMap((f) => /value="(PHOTOCOPY|REVAL)"/.exec(f)?.[1] ?? []);
    expect([kinds(lab), kinds(plain)]).toEqual([["PHOTOCOPY"], ["PHOTOCOPY", "REVAL"]]);
  });

  it("the after page has a box for each written paper with its mark, and what is typed there reaches the paper", async () => {
    const student = c.students[8]!;
    const k = await course(MANY, 14);
    const session = await sat("ZZ Page", student, [{ id: k, marks: { P1: 22, P2: 30, VI: 10, RE: 12 } }]);
    const id = (await askRevaluation(c.ctx("s9"), { sessionId: session, courseId: k, kind: "REVAL" })).id!;
    who.ctx = c.ctx("ctrl");
    const { default: AfterPage } = await import("@/app/(app)/exam-cell/after/page");
    const draw = async () => html(await AfterPage({ searchParams: Promise.resolve({}) }));
    const drawn = await draw();
    const form = [...drawn.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]).find((f) => f.includes(`value="${id}"`))!;
    expect(text(form)).toContain("New mark in First paper (now 22 of 50)");
    expect(text(form)).toContain("Leave a paper empty where its mark stands as it is.");
    expect([...form.matchAll(/name="(paper\.[^"]+|marks)"/g)].map((m) => m[1])).toEqual(["paper.P1", "paper.P2"]);
    const { decideRevaluationAction } = await import("@/app/(app)/exam-cell/actions");
    const press = async (fields: Record<string, string>) => {
      const f = new FormData();
      for (const [name, value] of Object.entries({ revaluationId: id, back: "/exam-cell/after", outcome: "CHANGED", "paper.P1": "", "paper.P2": "", note: "", ...fields })) f.set(name, value);
      return decideRevaluationAction(FORM_IDLE, f);
    };
    expect(await press({})).toMatchObject({ ok: false, message: t("examCell.refuseRevalPaperNeeded") });
    expect(await press({ "paper.P2": "51" })).toMatchObject({ ok: false, field: "paper.P2" });
    // What is no number is said of the box it stands in, by the page's own name for it.
    for (const wrong of ["abc", "-1"]) expect(await press({ "paper.P1": "23", "paper.P2": wrong })).toMatchObject({ ok: false, field: "paper.P2" });
    expect(await press({ "paper.P2": "33" })).toMatchObject({ ok: true });
    expect((await latest(session, k)).parts).toMatchObject({ P1: 22_000, P2: 33_000 });
    expect(text(await draw())).toContain("74 → 77 (Second paper: 30 → 33)");
  });
});

it("a transcript prints the marks by part, the total's pass mark where that alone was missed, and nothing for a paper cancelled for malpractice", async () => {
  const student = c.students[1]!;
  // 20 of 50 and 17.5 of 50 meet 40 % and 35 %, and 37.5 of 100 does not meet 40 %.
  const [short, cut] = [await course(planOf(["IN", "Tests", IN, 50, 40], ["TH", "Theory paper", EX, 50, 35]), 20), await course(PUNE, 14)];
  const session = await c.session("ZZ Transcript", { students: [student], courses: [short, cut].map((courseId) => ({ courseId, kind: "REGULAR" as const })) });
  await type(session, short, student, { TH: 17.5 });
  await type(session, cut, student, { TH: 50, PR: 20 });
  const paperOf = await db.examSchedule.create({ data: { schoolId: c.id, sessionId: session, courseId: cut, courseCode: "ZZ", courseName: "ZZ", at: new Date("2026-12-01T05:00:00Z") }, select: { id: true } });
  await db.malpractice.create({ data: { schoolId: c.id, sessionId: session, scheduleId: paperOf.id, studentMembershipId: student, note: "ZZ", reportedByUserId: c.user.ctrl!, decision: "CANCEL_PAPER", decidedAt: new Date() } });
  await out(c, session);
  const id = (await issueDocument(c.ctx("ctrl"), { kind: "TRANSCRIPT", studentMembershipId: student })).id!;
  const term = (await dataOf(id)).terms.find((x) => x.sessionName.startsWith("ZZ Transcript"))!;
  expect(term.courses.map((k) => [k.points, k.marks?.totalMilli ?? null])).toEqual([[0, 37_500], [0, null]]);
  const paper = await printed(id, c.ctx("ctrl"));
  for (const line of ["Tests 20 of 50, passed", "Theory paper 17.5 of 50, passed", "The course's total 37.5 of 100, needs 40"]) expect(paper).toContain(line);
  expect(paper).not.toContain("Theory paper 50 of 70");
});

describe("a programme that gives its classes by the percentage of marks", () => {
  let p: College;
  let session: string;
  const RULES = { minPercentPerCourse: 40, atktLimit: 2, totalCredits: 7, internalMax: 30, externalMax: 70, minTermCredits: 0, maxTermCredits: 30, graceMaxPerCourse: 5, graceMaxPerSession: 10, classBands: [{ cls: "DISTINCTION", minSgpa: 7 }, { cls: "PASS", minSgpa: 0 }] };
  const BY_MARKS = { ...RULES, classBy: "PERCENT", percentBands: [{ cls: "DISTINCTION", minPercent: 75 }, { cls: "FIRST", minPercent: 60 }], subjectDistinctionPercent: 75 };
  const rules = (r: object) => db.scheme.update({ where: { id: p.schemeId }, data: { passingRules: JSON.stringify(r) } });
  const issue = async (kind: "GRADE_CARD" | "TRANSCRIPT" | "DEGREE", s: number, sessionId?: string) => (await issueDocument(p.ctx("ctrl"), { kind, studentMembershipId: p.students[s]!, ...(sessionId ? { sessionId } : {}) })).id!;
  beforeAll(async () => {
    p = await makeCollege("GapRevalueP", { students: 2, autonomous: true });
    await rules(BY_MARKS);
    shut.open = true;
    session = await p.session("ZZ Marks");
    // 75 and 69 of 100 are 72 %; the second student has 80 and fails the other with 30.
    for (const [k, a, b] of [[p.c1, 55, 60], [p.c2, 49, 10]] as const) {
      await p.mark(session, k, p.students[0]!, a * 1000);
      await p.mark(session, k, p.students[1]!, b * 1000);
    }
    await out(p, session);
  }, 120_000);
  afterAll(async () => {
    shut.open = false;
    if (p) await p.drop();
  }, 120_000);

  it("72 % is a first class, 75 in one subject is a distinction in that subject alone, on the page and on the card", async () => {
    const mine = myExamsSchema.parse(await myExams(p.ctx("s1"))).results[0]!.result;
    expect([mine.percentMilli, mine.cls, mine.courses.filter((k) => k.distinction).map((k) => k.courseId)]).toEqual([72_000, "FIRST", [p.c1]]);
    const id = await issue("GRADE_CARD", 0);
    const card = (await dataOf(id)).terms[0]!;
    expect([card.percentMilli, card.cls, card.courses.map((k) => [k.name, k.distinction ?? false])]).toEqual([72_000, "FIRST", [["ZZ Mechanics", true], ["ZZ Optics", false]]]);
    const paper = await printed(id, p.ctx("s1"));
    expect(paper).toContain("ZZ Mechanics · Distinction in this subject");
    expect(paper).toContain("72.00% of the marks");
    expect(paper.split("istinction").length - 1).toBe(1);
  });

  it("no class is worked out from the average for the whole programme: not on the card, the transcript, the degree or the convocation list", async () => {
    for (const kind of ["GRADE_CARD", "TRANSCRIPT", "DEGREE"] as const) expect((await dataOf(await issue(kind, 0)))).toMatchObject({ cls: null, classBy: "PERCENT" });
    expect(await programmeCompletion(p.id, p.students[0]!)).toMatchObject({ finished: true, cls: null });
    const year = new Date().getFullYear();
    await buildConvocation(p.ctx("ctrl"), { year, finalize: false });
    const list = await db.convocation.findUniqueOrThrow({ where: { schoolId_year: { schoolId: p.id, year } } });
    expect(JSON.parse(list.listJson)).toMatchObject([{ studentMembershipId: p.students[0], cls: null }]);
    const degree = await printed(await issue("DEGREE", 0), p.ctx("ctrl"));
    const { cgpa } = await dataOf(await issue("TRANSCRIPT", 0));
    expect(cgpa).toBeGreaterThanOrEqual(7);
    expect(degree).toContain(`with a CGPA of ${cgpa!.toFixed(2)}.`);
    expect(degree).not.toMatch(/class|distinction|—/i);
  });

  it("a subject passed later in a repeat examination: its percentage is of the marks as they stand, with no class and no distinction", async () => {
    const repeat = await p.session("ZZ Repeat", { kind: "SUPPLEMENTARY", students: [p.students[1]!], courses: [{ courseId: p.c2, kind: "BACKLOG" }] });
    await p.mark(repeat, p.c2, p.students[1]!, 40_000);
    await out(p, repeat);
    // 80 and now 60 of 100.
    const card = (await dataOf(await issue("GRADE_CARD", 1, session))).terms[0]!;
    expect([card.percentMilli, card.status, card.cls, card.courses.some((k) => k.distinction)]).toEqual([70_000, "PASS", null, false]);
    expect((await myExams(p.ctx("s2"))).results.map((r) => r.result.percentMilli ?? null)).toEqual([null, 55_000]);
  });

  it("a scheme that goes by the average prints its class as before, and shut no percentage is shown", async () => {
    shut.open = false;
    expect((await myExams(p.ctx("s1"))).results[0]!.result).not.toHaveProperty("percentMilli");
    await rules(RULES);
    for (const open of [true, false]) {
      shut.open = open;
      const degree = await dataOf(await issue("DEGREE", 0));
      expect(degree.cls).toBe("DISTINCTION");
      // Nothing new on the paper of a course and a programme that use nothing new, so a card that says the same is kept.
      expect(Object.keys(degree).sort()).toEqual(["cgpa", "cls", "college", "creditsEarned", "kind", "student", "terms", "yearOfPassing"]);
      expect(Object.keys(degree.terms[0]!).sort()).toEqual(["cls", "courses", "credits", "publishedOn", "sessionName", "sgpa", "status"]);
      expect(Object.keys(degree.terms[0]!.courses[0]!).sort()).toEqual(["code", "credits", "grade", "name", "points", "status"]);
      expect(await printed(await issue("DEGREE", 0), p.ctx("ctrl"))).toContain(": First class with distinction.");
    }
    await rules(BY_MARKS);
    shut.open = true;
  });
});

it("a long term with its marks by part runs over the page and loses no subject", async () => {
  const student = c.students[0]!;
  const id = (await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: student })).id!;
  const data = await dataOf(id);
  const one = data.terms[0]!.courses[0]!;
  data.terms[0]!.courses = Array.from({ length: 16 }, (_, i) => ({ ...one, code: `ZL${i}Q`, name: `ZZ Long ${i}` }));
  await db.examDocument.update({ where: { id }, data: { dataJson: JSON.stringify(data) } });
  const paper = await printed(id, c.ctx("s1"));
  for (let i = 0; i < 16; i += 1) expect(paper).toContain(`ZL${i}Q`);
  expect(paper.split("Theory paper 31 of 70, passed").length - 1).toBe(16);
  expect(paper).toContain("CGPA");
});
