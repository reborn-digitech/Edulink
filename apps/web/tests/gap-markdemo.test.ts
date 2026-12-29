/**
 * THE TABLES OF MARKS, OPENED TO COLLEGES (gaps of the college side, 23 December 2026).
 *
 *   what earlier readers left open: a scheme or a table saved while marks are locked or corrected; grace judged on a
 *   file read again; an order put on the wrong student's form; a course sat again as the term's own; a cancelled paper;
 *   a new mark typed beside "unchanged"
 *   the samples' figures, each pattern worked by hand from its ordinance (scripts/zz-marks-plan.ts)
 *   results published before read the same, figure for figure
 *   from the table to the grade card, on the page and in the paper
 *   a college with no table of its own is offered nothing it was not offered before
 *
 * Scratch ZZ colleges of this suite's own (tag "GapMarkdemo…"), removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: typeof React }).React = React;

const who = vi.hoisted(() => ({ ctx: null as unknown }));
/** Null, as everywhere but in the comparison with the pages before: as the code ships it. */
const gate = vi.hoisted(() => ({ open: null as boolean | null }));
vi.mock("@/lib/marks-plan", async (original) => {
  const real = await original<typeof import("@/lib/marks-plan")>();
  return { ...real, get MARKS_PLAN_OPEN() { return gate.open ?? real.MARKS_PLAN_OPEN; } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<object>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx, requireContext: async () => who.ctx }));

import { marksPlanSchema, myExamsSchema, partsGivenBy, partsMax, type GivenBy, type MarksPlan, type PartKind } from "@edulink/contracts";
import { MyExamsView } from "@/components/exam-cell/mine";
import { ToastProvider } from "@/components/ui/toast";
import { saveCourse } from "@/lib/academics";
import { lockInternal, moderateComponent, saveComponent, saveInternalMarks } from "@/lib/academics-assessment";
import { renderExamDocumentPdf } from "@/lib/exam-cell-pdf";
import { LatePaperCard } from "@/components/exam-cell/late-paper";
import { decideForm, sessionView, submitForm } from "@/lib/exam-cell";
import { reportMalpractice } from "@/lib/exam-unfair";
import { addBacklog, addLatePaper, afterView, askRevaluation, decideRevaluation, documentForPdf, issueDocument, latePapers, myExams, ordersToTakeBack, takeLatePaperBack } from "@/lib/exam-cell-after";
import { correctMark, decideGrace, enterMarks, examAnalytics, importMarks, proposeGrace, publishRun, resultPartsCsv, resultsCsv, resultsView, runResults } from "@/lib/exam-cell-marks";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import type { ActiveContext } from "@/lib/session";
import { percentOfMarks } from "@/lib/marks-plan";
import { buildMarksPlans } from "../scripts/zz-marks-plan";
import { problemsOfParts } from "./exam-parts-audit";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

const t = translator("en");
const IN = "COLLEGE" as const;
const EX = "EXAMINATION" as const;
type P = [key: string, name: string, givenBy: GivenBy, max: number, minPercent: number | null, kind?: PartKind];
const planOf = (...parts: P[]): MarksPlan => marksPlanSchema.parse({ parts: parts.map(([key, name, givenBy, max, min, kind = "WRITTEN"]) => ({ key, name, short: key, kind, head: null, givenBy, max, minPercent: min })), heads: [], minPercent: 40, resit: "PARTS" });
const PUNE = planOf(["IN", "Tests", IN, 30, 40], ["TH", "Theory paper", EX, 70, 40]);
const TWO_INSIDE = planOf(["IN", "Tests", IN, 20, 40], ["TW", "Term work", IN, 10, 40, "TERM_WORK"], ["TH", "Theory paper", EX, 70, 40]);

const made: College[] = [];
let n = 0;
async function college(tag: string, opts: Parameters<typeof makeCollege>[1] = {}): Promise<College> {
  const c = await makeCollege(`GapMarkdemo${tag}`, opts);
  made.push(c);
  await db.academicYear.create({ data: { schoolId: c.id, name: "ZZ 2026-27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true } });
  return c;
}
afterAll(async () => {
  for (const c of made) await c.drop();
  await db.$disconnect();
}, 120_000);

async function settled(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(React.Children.toArray(node).map(settled));
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return node;
  if (typeof node.type === "function" && node.type.constructor.name === "AsyncFunction") return settled(await (node.type as (p: unknown) => Promise<React.ReactNode>)(node.props));
  return node.props.children === undefined ? node : { ...node, props: { ...node.props, children: await settled(node.props.children) } };
}
const html = async (page: React.ReactNode) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await settled(page))));
const text = (x: string) => x.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const minePage = async (ctx: ActiveContext) => text(await html(MyExamsView({ data: myExamsSchema.parse(await myExams(ctx)), t, locale: "en", back: "/student/exams", title: "ZZ" })));

/** A course, with its own table or by the scheme, taught in the college's term. */
async function course(c: College, plan: MarksPlan | null, schemeId = c.schemeId): Promise<{ id: string; code: string; offering: string }> {
  const code = `ZGM${(n += 1)}${c.suffix}`.slice(0, 16);
  const { id } = await db.course.create({ data: { schoolId: c.id, schemeId, code, name: `ZZ Course ${n}`, semester: 1, creditsL: 3, marksPlan: plan ? JSON.stringify(plan) : null }, select: { id: true } });
  return { id, code, offering: (await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId: id }, select: { id: true } })).id };
}
type Marks = Record<string, number | null>;
/** The head's lock of a course's college marks, by part; `at` where the day matters. */
const lock = (c: College, offeringId: string, plan: MarksPlan, marks: Record<string, Record<string, number>>, at?: Date) =>
  db.internalLock.create({ data: { schoolId: c.id, offeringId, termId: c.term, outOf: partsMax(partsGivenBy(plan, IN)), totalsJson: JSON.stringify(Object.entries(marks).map(([studentMembershipId, m]) => ({ studentMembershipId, totalHundredths: Object.values(m).reduce((a, x) => a + x * 100, 0), parts: Object.fromEntries(Object.entries(m).map(([k, x]) => [k, x * 100])) }))), lockedByUserId: c.user.ctrl!, ...(at ? { lockedAt: at } : {}) } });
/** Both entries of each examination part, agreed; null is an absence. */
async function type(c: College, session: string, courseId: string, studentMembershipId: string, marks: Marks, o: { source?: string } = {}): Promise<void> {
  const entry = (m: number | null, byUserId: string) => ({ milli: m === null ? null : m * 1000, absent: m === null, byUserId, at: "2026-12-01T05:00:00.000Z" });
  const partsJson = JSON.stringify(Object.fromEntries(Object.entries(marks).map(([p, m]) => [p, { entry1: entry(m, c.user.ctrl!), entry2: entry(m, c.user.ctrl2!), milli: m === null ? null : m * 1000, absent: m === null, matched: true, graceMilli: 0 }])));
  const got = Object.values(marks).filter((m): m is number => m !== null);
  await db.examMark.create({ data: { schoolId: c.id, sessionId: session, courseId, studentMembershipId, externalMilli: got.length ? got.reduce((a, m) => a + m, 0) * 1000 : null, absent: got.length === 0, matched: true, partsJson, source: o.source ?? "DOUBLE_ENTRY", version: 1, enteredByUserId: c.user.ctrl! } });
}
const out = async (c: College, session: string, reason?: string) => {
  const run = (await runResults(c.ctx("ctrl"), session, reason)).id!;
  await publishRun(c.ctx(reason ? "principal" : "ctrl"), session, run);
  return run;
};
const latest = (session: string, courseId: string, student: string) => db.examMark.findFirstOrThrow({ where: { sessionId: session, courseId, studentMembershipId: student }, orderBy: { version: "desc" } });
/** Holds a course's row as a save holds it, starts `act`, writes, and lets go: what `act` read before is by then old. */
async function whileSaving<T>(courseId: string, act: () => Promise<T>, write: (tx: typeof db) => Promise<unknown>): Promise<T> {
  let acting: Promise<T> | undefined;
  await db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "id" = ${courseId} FOR UPDATE`;
      acting = act();
      acting.catch(() => undefined);
      await new Promise((r) => setTimeout(r, 900));
      await write(tx as typeof db);
    },
    { timeout: 15_000 },
  );
  return acting!;
}

/** One more person of the college, whom `drop()` takes with the rest. */
async function member(c: College, key: string, role: string): Promise<ActiveContext> {
  const { id } = await db.user.create({ data: { name: `ZZ Gap markdemo ${key}`, email: `zz-tacec-markdemo-${key}-${c.stamp}@test.invalid` }, select: { id: true } });
  const m = await db.membership.create({ data: { userId: id, schoolId: c.id, role, status: "ACTIVE" }, select: { id: true } });
  return { ...c.ctx("ctrl"), membershipId: m.id, role: role as never, user: { ...c.ctx("ctrl").user, id } };
}

describe("marks and rules saved at one moment", () => {
  let c: College;
  let hod: ActiveContext;
  beforeAll(async () => {
    c = await college("Locks", { students: 2 });
    const user = await db.user.create({ data: { name: "ZZ Gap markdemo head", email: `zz-gap-markdemo-hod-${c.stamp}@test.invalid` }, select: { id: true } });
    const member = await db.membership.create({ data: { userId: user.id, schoolId: c.id, role: "HOD", status: "ACTIVE" }, select: { id: true } });
    hod = { ...c.ctx("ctrl"), membershipId: member.id, role: "HOD" as never, user: { ...c.ctx("ctrl").user, id: user.id } };
    const { departmentId } = await db.programme.findUniqueOrThrow({ where: { id: c.programmeId }, select: { departmentId: true } });
    await db.department.update({ where: { id: departmentId }, data: { hodMembershipId: member.id } });
  }, 120_000);

  it("the scheme's internal maximum changed while the head locks: nothing is frozen out of the old one", async () => {
    const from = await db.scheme.findUniqueOrThrow({ where: { id: c.schemeId } });
    const { id: schemeId } = await db.scheme.create({ data: { schoolId: c.id, programmeId: c.programmeId, name: "ZZ Markdemo lock", effectiveYear: 2025, gradingTable: from.gradingTable, passingRules: from.passingRules }, select: { id: true } });
    const k = await course(c, null, schemeId);
    await db.internalComponent.create({ data: { schoolId: c.id, offeringId: k.offering, name: "ZZ Test", kind: "UNIT_TEST", maxMarks: 30, weight: 30, position: 1, moderatedAt: new Date() } });
    const now = JSON.stringify({ ...(JSON.parse(from.passingRules) as object), internalMax: 40, externalMax: 60 });
    expect(await refusalOf(whileSaving(k.id, () => lockInternal(hod, k.offering), (tx) => tx.scheme.update({ where: { id: schemeId }, data: { passingRules: now } })))).toMatchObject({ key: "academics.refuseWeightsNotTotal", vars: { max: 40, total: 30 } });
    expect(await db.internalLock.count({ where: { offeringId: k.offering } })).toBe(0);
  }, 30_000);

  it("a table saved while a mark is corrected before publication: the correction by the old table is refused", async () => {
    const s = c.students[0]!;
    const k = await course(c, PUNE);
    const session = await c.session(`ZZ Correct ${n}`, { students: [s], courses: [{ courseId: k.id, kind: "REGULAR" }] });
    await type(c, session, k.id, s, { TH: 20 });
    // A later version (an approved grace) stands over the entries, so the way is a correction.
    const v1 = await latest(session, k.id, s);
    await db.examMark.create({ data: { schoolId: c.id, sessionId: session, courseId: k.id, studentMembershipId: s, externalMilli: v1.externalMilli, partsJson: v1.partsJson, matched: true, source: "GRACE", version: 2, enteredByUserId: c.user.ctrl! } });
    const smaller = { ...PUNE, parts: PUNE.parts.map((p) => (p.key === "TH" ? { ...p, max: 45 } : p)) };
    const correct = () => correctMark(c.ctx("ctrl"), session, { courseId: k.id, studentMembershipId: s, marks: 60, absent: false, reason: "ZZ typed wrongly", partKey: "TH" });
    expect(await refusalOf(whileSaving(k.id, correct, (tx) => tx.course.update({ where: { id: k.id }, data: { marksPlan: JSON.stringify(smaller) } })))).toMatchObject({ key: "examCell.refuseTableChanged", status: 409 });
    expect((await latest(session, k.id, s)).version).toBe(2);
  }, 30_000);
});

describe("grace, and the university's file read again", () => {
  it("is judged with the college's locked marks: grace a raised paper no longer needs comes off, also where the college gives two parts", async () => {
    const c = await college("Grace", { students: 1 });
    const s = c.students[0]!;
    const code = (await db.membership.findUniqueOrThrow({ where: { id: s } })).studentCode!;
    for (const plan of [PUNE, TWO_INSIDE]) {
      const k = await course(c, plan);
      await lock(c, k.offering, plan, { [s]: plan === PUNE ? { IN: 14 } : { IN: 9, TW: 5 } });
      const session = await c.session(`ZZ Import ${n}`, { students: [s], courses: [{ courseId: k.id, kind: "REGULAR" }] });
      const file = (mark: number) => importMarks(c.ctx("ctrl"), session, `PRN,SEAT_NO,COURSE_CODE,PART,MARKS\n,${code},${k.code},TH,${mark}`);
      expect(await file(26)).toMatchObject({ created: 1, unmatched: [] });
      const g = await proposeGrace(c.ctx("ctrl"), session, { courseId: k.id, studentMembershipId: s, marks: 2, rule: "TO_PASS", reason: "ZZ two short", partKey: "TH" });
      await decideGrace(c.ctx("principal"), g.id!, { approve: true });
      expect((await latest(session, k.id, s)).graceMilli).toBe(2_000);
      // The university's second file: 30 of 70 passes by itself.
      expect(await file(30)).toMatchObject({ created: 1, unmatched: [] });
      expect(await latest(session, k.id, s), plan.parts.map((p) => p.key).join()).toMatchObject({ externalMilli: 30_000, graceMilli: 0, reason: expect.stringContaining("Grace to pass no longer applies") });
    }
  }, 60_000);
});

describe("grace, and a mark corrected after the result", () => {
  it("is judged with the college's marks of that result, not with those of a later teaching", async () => {
    const c = await college("Taught", { students: 1 });
    const s = c.students[0]!;
    const k = await course(c, PUNE);
    await lock(c, k.offering, PUNE, { [s]: { IN: 14 } }, new Date(Date.now() - 86_400_000));
    const session = await c.session("ZZ Taught", { courses: [{ courseId: k.id, kind: "REGULAR" }] });
    await type(c, session, k.id, s, { TH: 26 });
    const g = await proposeGrace(c.ctx("ctrl"), session, { courseId: k.id, studentMembershipId: s, marks: 2, rule: "TO_PASS", reason: "ZZ two short", partKey: "TH" });
    await decideGrace(c.ctx("principal"), g.id!, { approve: true });
    await out(c, session);
    const { id: termId } = await db.academicTerm.create({ data: { schoolId: c.id, name: `ZZ Later ${c.stamp}`, academicYear: "2027-28", startsOn: "2027-07-01", endsOn: "2027-11-30", registrationOpensOn: "2027-07-01", registrationClosesOn: "2027-07-15" }, select: { id: true } });
    const { id: later } = await db.courseOffering.create({ data: { schoolId: c.id, termId, courseId: k.id }, select: { id: true } });
    await lock(c, later, PUNE, { [s]: { IN: 5 } });
    await correctMark(c.ctx("ctrl"), session, { courseId: k.id, studentMembershipId: s, marks: 27, absent: false, reason: "ZZ one more", partKey: "TH" });
    expect(await latest(session, k.id, s)).toMatchObject({ externalMilli: 27_000, graceMilli: 2_000 });
  }, 60_000);
});

describe("an old paper whose examination is passed", () => {
  let c: College;
  let k: { id: string; code: string; offering: string };
  beforeAll(async () => {
    c = await college("Again", { students: 2 });
    k = await course(c, PUNE);
    await lock(c, k.offering, PUNE, { [c.students[0]!]: { IN: 5 }, [c.students[1]!]: { IN: 5 } });
    const may = await c.session("ZZ May", { courses: [{ courseId: k.id, kind: "REGULAR" }] });
    for (const s of c.students) await type(c, may, k.id, s, { TH: 50 });
    await out(c, may);
  }, 120_000);

  it("waits, and says so; registered on the course again, its paper is on the form and nothing says there is none to sit", async () => {
    const [s1, s2] = c.students as [string, string];
    const waits = async (s: string) => (await afterView(c.ctx("ctrl"))).backlogs.find((b) => b.studentMembershipId === s)!.waitsForMarks ?? false;
    expect([await waits(s1), await waits(s2)]).toEqual([true, true]);
    const next = await c.session("ZZ December", { status: "FORMS", students: [s1], courses: [{ courseId: k.id, kind: "REGULAR" }] });
    const mine = myExamsSchema.parse(await myExams(c.ctx("s1")));
    expect(mine.forms.find((f) => f.sessionId === next)!.courses.map((x) => [x.code, x.kind])).toEqual([[k.code, "REGULAR"]]);
    expect(mine.backlogs[0]).not.toHaveProperty("waitsForMarks");
    expect(await minePage(c.ctx("s1"))).not.toContain(t("examCell.waitsForMarks"));
    // The classmate who did not register still waits, on the page and on the desk's list.
    expect(await minePage(c.ctx("s2"))).toContain(t("examCell.waitsForMarks"));
    expect([await waits(s1), await waits(s2)]).toEqual([false, true]);
  }, 60_000);
});

describe("a paper cancelled for unfair means", () => {
  let c: College;
  const at: Record<string, string> = {};
  const codes: Record<string, string> = {};
  beforeAll(async () => {
    c = await college("Cancel", { students: 2 });
    const [s1, s2] = c.students as [string, string];
    // The second is short in the tests too, so "every pass mark met" cannot tell the cancellation.
    const k = await course(c, PUNE);
    await lock(c, k.offering, PUNE, { [s1]: { IN: 20 }, [s2]: { IN: 5 } });
    const session = await c.session("ZZ Cancelled", { courses: [{ courseId: k.id, kind: "REGULAR" }, { courseId: c.c1, kind: "REGULAR" }] });
    for (const s of [s1, s2]) {
      await type(c, session, k.id, s, { TH: 50 });
      await c.mark(session, c.c1, s, 50_000);
      for (const courseId of [k.id, c.c1]) {
        const { id: scheduleId } = await db.examSchedule.upsert({ where: { sessionId_courseId: { sessionId: session, courseId } }, create: { schoolId: c.id, sessionId: session, courseId, courseCode: "ZZ", courseName: "ZZ", at: new Date("2026-12-05T05:00:00Z"), durationMin: 180 }, update: {}, select: { id: true } });
        await db.malpractice.create({ data: { schoolId: c.id, sessionId: session, scheduleId, studentMembershipId: s, note: "ZZ chit", reportedByUserId: c.user.ctrl!, decision: "CANCEL_PAPER", decidedAt: new Date(), decidedByUserId: c.user.principal! } });
      }
    }
    Object.assign(at, { session, k: k.id, run: await out(c, session) });
    codes.k = k.code;
  }, 120_000);

  it("shows its grade alone and says that it was cancelled, to the student and on the exam cell's page; a course without a table reads as before", async () => {
    const view = await resultsView(c.ctx("ctrl"), at.session!);
    for (const row of view.rows) {
      const own = row.courses.find((x) => x.courseId === at.k)!;
      expect([own.grade, own.status === "PASS", own.cancelled, own.parts, own.heads, own.total]).toEqual(["F", false, true, undefined, undefined, undefined]);
      expect(row.courses.find((x) => x.courseId === c.c1)).not.toHaveProperty("cancelled");
    }
    for (const s of ["s1", "s2"] as const) {
      const page = await minePage(c.ctx(s));
      expect(page).toContain("This paper was cancelled");
      expect(page.split("This paper was cancelled")).toHaveLength(2);
      for (const wrong of ["Theory paper 50 of 70", "Tests 5 of 30"]) expect(page).not.toContain(wrong);
    }
    // Its marks count for nothing, so the file by part has no line for it.
    expect((await resultPartsCsv(c.ctx("ctrl"), at.session!)).csv.trim().split("\n")).toHaveLength(1);
    // The first student has 70 of 100 in both courses: only the one without a table prints it. Neither pass mark counts as reached.
    expect((await minePage(c.ctx("s1"))).split("70 / 100")).toHaveLength(2);
    const rates = (await examAnalytics(c.ctx("ctrl"))).byCourse.find((x) => x.key === at.k)!;
    expect([rates.passed, rates.parts!.map((p) => [p.key, p.passed])]).toEqual([0, [["IN", 0], ["TH", 0]]]);
    const rows = await db.courseResult.findMany({ where: { runId: at.run, studentMembershipId: c.students[0]! } });
    expect(rows.map((r) => r.totalMilli)).toEqual([70_000, 70_000]);
    expect(percentOfMarks(rows)).toBe(35_000);
    // The second is short in the tests as well: the grade card prints no mark of the cancelled course either.
    const issued = await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: c.students[1]!, sessionId: at.session! });
    const card = JSON.stringify(await documentForPdf(c.ctx("ctrl"), issued.id!));
    expect(card).toContain(codes.k);
    expect(card).not.toContain("Theory paper");
  });
});

describe("a revaluation decided", () => {
  it("a new mark typed beside any other outcome than a change is refused at its box, and nothing is decided", async () => {
    const c = await college("Reval", { students: 1 });
    const s = c.students[0]!;
    const k = await course(c, PUNE);
    await lock(c, k.offering, PUNE, { [s]: { IN: 14 } });
    const session = await c.session("ZZ Reval", { courses: [{ courseId: k.id, kind: "REGULAR" }] });
    await type(c, session, k.id, s, { TH: 26 });
    await out(c, session);
    const id = (await askRevaluation(c.ctx("s1"), { sessionId: session, courseId: k.id, kind: "REVAL" })).id!;
    await expect(decideRevaluation(c.ctx("ctrl"), id, { outcome: "UNCHANGED", papers: [{ partKey: "TH", marks: 31 }] })).rejects.toMatchObject({ key: "examCell.refuseRevalOutcome", status: 422, field: "paper.TH" });
    await expect(decideRevaluation(c.ctx("ctrl"), id, { outcome: "UNCHANGED", marks: 31 })).rejects.toMatchObject({ key: "examCell.refuseRevalOutcome", field: "marks" });
    expect((await db.revaluation.findUniqueOrThrow({ where: { id } })).status).toBe("ASKED");
    // Left empty, or the mark that stands typed again, it is unchanged as chosen.
    expect(await decideRevaluation(c.ctx("ctrl"), id, { outcome: "UNCHANGED", papers: [{ partKey: "TH", marks: 26 }] })).toMatchObject({ ok: true });
    expect((await latest(session, k.id, s)).version).toBe(1);
  }, 60_000);

  it("the same in a course without a table of its own", async () => {
    const c = await college("RevalPlain", { students: 1 });
    const s = c.students[0]!;
    const k = await course(c, null);
    const session = await c.session("ZZ Reval plain", { courses: [{ courseId: k.id, kind: "REGULAR" }] });
    const code = (await db.membership.findUniqueOrThrow({ where: { id: s } })).studentCode!;
    expect(await importMarks(c.ctx("ctrl"), session, `PRN,SEAT_NO,COURSE_CODE,INTERNAL,EXTERNAL\n,${code},${k.code},20,40`)).toMatchObject({ created: 1 });
    await out(c, session);
    const id = (await askRevaluation(c.ctx("s1"), { sessionId: session, courseId: k.id, kind: "REVAL" })).id!;
    await expect(decideRevaluation(c.ctx("ctrl"), id, { outcome: "UNCHANGED", marks: 45 })).rejects.toMatchObject({ key: "examCell.refuseRevalOutcome", status: 422, field: "marks" });
    expect((await db.revaluation.findUniqueOrThrow({ where: { id } })).status).toBe("ASKED");
    expect(await decideRevaluation(c.ctx("ctrl"), id, { outcome: "UNCHANGED", marks: 40 })).toMatchObject({ ok: true });
    expect((await latest(session, k.id, s)).version).toBe(1);
  }, 60_000);
});

describe("an order put on the wrong student's form, taken back", () => {
  let c: College;
  let other: College;
  let head = "";
  const RS = 100;
  const ORDER = { number: "ZZ/Exam/41", day: "2026-09-01" };
  /** An old paper of a student: past its last day, or still in time. */
  async function owed(student: string, past: boolean): Promise<string> {
    const k = await course(c, null);
    await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: student, courseId: k.id, status: "OPEN", firstFailedAt: new Date(past ? "2015-01-10T06:00:00Z" : "2026-01-10T06:00:00Z"), firstFailedSessionId: "zz-gap-markdemo-before", attempts: 1 } });
    return k.id;
  }
  const taking = async (name: string, status = "FORMS") => (await db.examSession.create({ data: { schoolId: c.id, name: `${name} ${(n += 1)} ${c.stamp}`, kind: "SUPPLEMENTARY", termId: c.term, status, feePerCoursePaise: 200 * RS, feePerBacklogPaise: 500 * RS, feeHeadId: head }, select: { id: true } })).id;
  const formOf = (sessionId: string, student: string) => db.examForm.findUniqueOrThrow({ where: { sessionId_studentMembershipId: { sessionId, studentMembershipId: student } } });
  const papers = async (sessionId: string, student: string) => (JSON.parse((await formOf(sessionId, student)).coursesJson) as { courseId: string }[]).map((x) => x.courseId);
  const charges = async (student: string) => (await db.feeDemand.findMany({ where: { studentMembershipId: student }, orderBy: { createdAt: "asc" }, select: { status: true, netPaise: true } })).map((d) => [d.status, d.netPaise / RS]);
  const take = (sessionId: string, studentMembershipId: string, courseId: string, by = c.ctx("ctrl")) => takeLatePaperBack(by, sessionId, { studentMembershipId, courseId });
  const put = (sessionId: string, studentMembershipId: string, courseId: string) => addLatePaper(c.ctx("ctrl"), sessionId, { studentMembershipId, courseId, order: ORDER });
  beforeAll(async () => {
    [c, other] = await Promise.all([college("Order", { students: 6 }), college("OrderB", { students: 1 })]);
    head = (await db.feeHead.create({ data: { schoolId: c.id, name: "ZZ Examination", code: "EXM", kind: "EXAM" }, select: { id: true } })).id;
    await db.programme.update({ where: { id: c.programmeId }, data: { maxYears: 12 } });
  }, 120_000);

  it("comes off a form not yet sent, once, and the student is told; the paper stays owed; nobody but the college's controller may, and one of the term's own is not found", async () => {
    const s = c.students[0]!;
    const paper = await owed(s, true);
    const session = await taking("ZZ Wrong");
    await put(session, s, paper);
    const page = async () => html(LatePaperCard({ t, session: await sessionView(c.ctx("ctrl"), session), late: await latePapers(c.ctx("ctrl"), session), mayTakeBack: await ordersToTakeBack(c.ctx("ctrl"), session), back: "/exam-cell" }));
    expect(await page()).toContain("Take back");
    expect((await ordersToTakeBack(c.ctx("principal"), session)).size).toBe(0);
    for (const by of [c.ctx("s1"), c.ctx("principal"), c.ctx("ctrl", "ADMIN")]) await expect(take(session, s, paper, by)).rejects.toMatchObject({ name: "AccessError" });
    await expect(take(session, s, paper, other.ctx("ctrl"))).rejects.toMatchObject({ key: "access.thatContentNoLongerExists" });
    expect(await papers(session, s)).toEqual([paper]);
    const both = await Promise.all([take(session, s, paper), take(session, s, paper)]);
    expect(both.map((r) => [r.ok, r.count])).toEqual([[true, null], [true, null]]);
    // It held nothing else and nothing was charged for it, so the form goes with its only paper (MRK-1).
    expect(await db.examForm.count({ where: { sessionId: session, studentMembershipId: s } })).toBe(0);
    expect(await db.notification.findMany({ where: { userId: c.user.s1!, titleKey: "examCell.notifyLateBack" }, select: { bodyKey: true } })).toEqual([{ bodyKey: "examCell.notifyLateBackBody" }]);
    expect(await db.auditLog.count({ where: { schoolId: c.id, action: "exam.backlog.orderBack", actorUserId: c.user.ctrl! } })).toBe(1);
    expect((await db.backlog.findFirstOrThrow({ where: { studentMembershipId: s, courseId: paper } })).status).toBe("OPEN");
    expect(await page()).not.toContain("Take back");
    // Put on by nobody's order: the student's own to leave.
    const inTime = await owed(s, false);
    await addBacklog(c.ctx("s1"), { sessionId: session, courseId: inTime });
    await expect(take(session, s, inTime)).rejects.toMatchObject({ key: "access.thatContentNoLongerExists" });
  }, 60_000);

  it("a form that went back for it is asked again without it, and is charged for its own papers alone", async () => {
    const s = c.students[1]!;
    const [late, own] = [await owed(s, true), await owed(s, false)];
    const session = await taking("ZZ Sent");
    await addBacklog(c.ctx("s2"), { sessionId: session, courseId: own });
    await submitForm(c.ctx("s2"), (await formOf(session, s)).id);
    expect(await put(session, s, late)).toMatchObject({ count: 1 });
    expect(await take(session, s, late)).toMatchObject({ count: 1 });
    const f = await formOf(session, s);
    expect([f.status, await papers(session, s)]).toEqual(["REFUSED", [own]]);
    expect(f.refusalReason).toContain("put here by mistake");
    await submitForm(c.ctx("s2"), f.id);
    expect(await charges(s)).toEqual([["CANCELLED", 500], ["OPEN", 500]]);
  }, 60_000);

  it("its share of a fee nobody has paid comes off with it, also where the whole was waived; once the fee is paid it stays", async () => {
    for (const [i, state] of [[2, "OPEN"], [3, "WAIVED"], [4, "PAID"]] as const) {
      const s = c.students[i]!;
      const me = `s${i + 1}` as const;
      const [late, own] = [await owed(s, true), await owed(s, false)];
      const session = await taking(`ZZ ${state}`);
      await put(session, s, late);
      await addBacklog(c.ctx(me), { sessionId: session, courseId: own });
      const { id } = await formOf(session, s);
      await submitForm(c.ctx(me), id);
      expect(await charges(s)).toEqual([["OPEN", 1000]]);
      if (state === "WAIVED") await decideForm(c.ctx("ctrl"), id, { approve: true, waiveFee: true, reason: "ZZ waived" });
      if (state === "PAID") await db.feeDemand.updateMany({ where: { studentMembershipId: s }, data: { status: "PAID", paidPaise: 1000 * RS } });
      if (state === "PAID") {
        expect(await refusalOf(take(session, s, late))).toMatchObject({ key: "examCell.refuseLateBackPaid", status: 409 });
        expect([(await papers(session, s)).sort(), await charges(s)]).toEqual([[late, own].sort(), [["PAID", 1000]]]);
        continue;
      }
      expect(await take(session, s, late)).toMatchObject({ ok: true, count: null });
      expect([await papers(session, s), (await formOf(session, s)).status, await charges(s)]).toEqual([[own], state === "OPEN" ? "SUBMITTED" : "APPROVED", state === "OPEN" ? [["OPEN", 500]] : [["WAIVED", 1000]]]);
    }
  }, 60_000);

  it("in the examination it may still come off, with its seat, until a mark or an absence stands for it; one typed at that moment is seen", async () => {
    const s = c.students[5]!;
    const [a, b, d] = [await owed(s, true), await owed(s, true), await owed(s, true)];
    const session = await taking("ZZ Conduct", "CONDUCT");
    const { id: formId } = await db.examForm.create({ data: { schoolId: c.id, sessionId: session, studentMembershipId: s, coursesJson: JSON.stringify([a, b, d].map((courseId) => ({ courseId, kind: "BACKLOG", order: ORDER }))), status: "APPROVED", lockedAt: new Date() }, select: { id: true } });
    const { id: scheduleId } = await db.examSchedule.create({ data: { schoolId: c.id, sessionId: session, courseId: a, courseCode: "ZZ", courseName: "ZZ", at: new Date("2026-12-05T05:00:00Z"), durationMin: 180 }, select: { id: true } });
    const { id: examRoomId } = await db.examRoom.create({ data: { schoolId: c.id, sessionId: session, scheduleId, name: "ZZ Hall", capacity: 4 }, select: { id: true } });
    await db.seating.create({ data: { schoolId: c.id, scheduleId, examRoomId, seatNo: 1, formId, studentMembershipId: s } });
    await db.examMark.create({ data: { schoolId: c.id, sessionId: session, courseId: b, studentMembershipId: s, absent: true, entry1Absent: true, entry1ByUserId: c.user.ctrl!, entry1At: new Date(), source: "DOUBLE_ENTRY", version: 1, enteredByUserId: c.user.ctrl! } });
    expect([...(await ordersToTakeBack(c.ctx("ctrl"), session))].sort()).toEqual([`${s}|${a}`, `${s}|${d}`].sort());
    expect(await refusalOf(take(session, s, b))).toMatchObject({ key: "examCell.refuseLateBackMarked", status: 409 });
    let taking2: Promise<unknown> | undefined;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${session} FOR UPDATE`;
      taking2 = refusalOf(take(session, s, d));
      await new Promise((r) => setTimeout(r, 700));
      await tx.examMark.create({ data: { schoolId: c.id, sessionId: session, courseId: d, studentMembershipId: s, entry1Milli: 30_000, entry1ByUserId: c.user.ctrl!, entry1At: new Date(), source: "DOUBLE_ENTRY", version: 1, enteredByUserId: c.user.ctrl! } });
    }, { timeout: 15_000 });
    expect(await taking2).toMatchObject({ key: "examCell.refuseLateBackMarked" });
    expect(await take(session, s, a)).toMatchObject({ ok: true });
    expect([(await papers(session, s)).sort(), await db.seating.count({ where: { formId } }), (await formOf(session, s)).status]).toEqual([[b, d].sort(), 0, "APPROVED"]);
  }, 60_000);

  it("at a college that names no head for the fee, the fee written on the form is that of the papers left", async () => {
    const s = c.students[0]!;
    const [late, own] = [await owed(s, true), await owed(s, false)];
    const session = await taking("ZZ No head");
    await db.examSession.update({ where: { id: session }, data: { feeHeadId: null } });
    await put(session, s, late);
    await addBacklog(c.ctx("s1"), { sessionId: session, courseId: own });
    await submitForm(c.ctx("s1"), (await formOf(session, s)).id);
    const fee = async () => [(await formOf(session, s)).feePaise / RS, (await formOf(session, s)).feeDemandId];
    expect(await fee()).toEqual([1000, null]);
    await take(session, s, late);
    expect(await fee()).toEqual([500, null]);
  }, 60_000);

  it("a mark typed or imported while the paper comes off is refused: none stands for a paper on no form", async () => {
    const s = c.students[5]!;
    const code = (await db.membership.findUniqueOrThrow({ where: { id: s } })).studentCode!;
    for (const plan of [null, PUNE]) {
      const k = await course(c, plan);
      const line = `PRN,SEAT_NO,COURSE_CODE,${plan ? "PART,MARKS" : "INTERNAL,EXTERNAL"}\n,${code},${k.code},${plan ? "TH,40" : "20,40"}`;
      const ways: [string, (session: string) => Promise<unknown>, unknown][] = [
        ["typed", (session) => refusalOf(enterMarks(c.ctx("ctrl"), session, { courseId: k.id, entries: [{ studentMembershipId: s, marks: 40, absent: false }] })), { key: "examCell.refuseNotSitting" }],
        ["imported", (session) => importMarks(c.ctx("ctrl"), session, line), { created: 0, unmatched: [{ line: 2 }] }],
      ];
      for (const [way, act, expected] of ways) {
        const session = await c.session(`ZZ Off ${way} ${plan ? "table" : "scheme"}`, { students: [s], courses: [{ courseId: k.id, kind: "BACKLOG" }] });
        let acting: Promise<unknown> | undefined;
        await db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${session} FOR UPDATE`;
          acting = act(session);
          await new Promise((r) => setTimeout(r, 700));
          await tx.examForm.updateMany({ where: { sessionId: session, studentMembershipId: s }, data: { coursesJson: "[]" } });
        }, { timeout: 15_000 });
        expect(await acting, `${way} ${plan ? "by the table" : "by the scheme"}`).toMatchObject(expected as object);
        expect(await db.examMark.count({ where: { sessionId: session } })).toBe(0);
      }
    }
  }, 60_000);

  it("a case of unfair means reported while the paper comes off is refused, as the mark is", async () => {
    const s = c.students[5]!;
    const k = await course(c, null);
    const session = await c.session("ZZ Off case", { students: [s], courses: [{ courseId: k.id, kind: "BACKLOG" }] });
    const { id: scheduleId } = await db.examSchedule.create({ data: { schoolId: c.id, sessionId: session, courseId: k.id, courseCode: "ZZ", courseName: "ZZ", at: new Date("2026-12-05T05:00:00Z"), durationMin: 180 }, select: { id: true } });
    const report = () => reportMalpractice(c.ctx("ctrl"), session, { scheduleId, studentMembershipId: s, note: "ZZ a slip" });
    let reporting: Promise<unknown> | undefined;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${session} FOR UPDATE`;
      reporting = refusalOf(report());
      await new Promise((r) => setTimeout(r, 700));
      await tx.examForm.updateMany({ where: { sessionId: session, studentMembershipId: s }, data: { coursesJson: "[]" } });
    }, { timeout: 15_000 });
    expect(await reporting).toMatchObject({ key: "examCell.refuseNotSitting", status: 422 });
    expect(await db.malpractice.count({ where: { sessionId: session } })).toBe(0);
    await db.examForm.updateMany({ where: { sessionId: session, studentMembershipId: s }, data: { coursesJson: JSON.stringify([{ courseId: k.id, kind: "BACKLOG" }]) } });
    expect(await report()).toMatchObject({ ok: true });
  }, 60_000);
});

describe("the sample courses, a table for each pattern", () => {
  const as = { slug: `zz-gap-markdemo-${Date.now()}`, name: "ZZ Gap markdemo Kanad", tag: `zz.gapmarkdemo.${Date.now()}` };
  let id = "";
  const people = () => db.user.findMany({ where: { memberships: { some: { schoolId: id } } }, select: { id: true, email: true } });
  beforeAll(async () => {
    id = (await buildMarksPlans(db as never, as)).id;
  }, 120_000);
  afterAll(async () => {
    if (!id) return;
    const ids = (await people()).filter((u) => u.email?.startsWith(as.tag)).map((u) => u.id);
    await db.notification.deleteMany({ where: { userId: { in: ids } } });
    await db.auditLog.deleteMany({ where: { schoolId: id } });
    await db.school.delete({ where: { id } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
  }, 120_000);
  const read = async (supplementary = false) => {
    const rows = await db.courseResult.findMany({ where: { schoolId: id, run: { status: "PUBLISHED", session: { kind: supplementary ? "SUPPLEMENTARY" : "REGULAR" } } }, select: { courseId: true, studentMembershipId: true, runId: true, totalMilli: true, maxMilli: true, grade: true, status: true } });
    const [courses, names, terms] = await Promise.all([
      db.course.findMany({ where: { schoolId: id }, select: { id: true, code: true } }),
      db.membership.findMany({ where: { schoolId: id }, select: { id: true, studentCode: true } }),
      db.termResult.findMany({ where: { schoolId: id }, select: { runId: true, studentMembershipId: true, cls: true } }),
    ]);
    return rows
      .map((r) => ({ by: `${names.find((m) => m.id === r.studentMembershipId)!.studentCode!.slice(-3)} ${courses.find((x) => x.id === r.courseId)!.code}`, is: [r.totalMilli / 1000, r.maxMilli / 1000, r.status === "PASS" ? "PASS" : "FAIL", r.grade, terms.find((x) => x.runId === r.runId && x.studentMembershipId === r.studentMembershipId)!.cls] }))
      .sort((a, b) => a.by.localeCompare(b.by))
      .map((r) => [r.by, ...r.is]);
  };

  it("come to the figures worked by hand, and a second run of the builder adds nothing", async () => {
    expect(await read()).toEqual([
      ["001 ENG101", 40, 100, "PASS", "P", "PASS"], // 12 of 30 and 28 of 70: 40 % of each
      ["002 ENG101", 71, 100, "FAIL", "F", null], // 11 of 30 is 36.7 %
      ["003 ENG201", 40, 100, "PASS", "P", "PASS"],
      ["004 ENG201", 37.5, 100, "FAIL", "F", null], // 17.5 of 50 is 35 %, and the whole falls short of 40
      ["005 DIP101", 108, 150, "PASS", "A", "FIRST"], // 72 %
      ["006 DIP101", 71, 150, "FAIL", "F", null], // self-learning 9 of 25 is 36 %
      ["007 DIP101", 72, 150, "PASS", "P", "PASS"], // theory 12 and 30, by the head
      ["008 PHA101", 38, 75, "PASS", "B", "SECOND"],
      ["009 PHA101", 37, 75, "FAIL", "F", null],
      ["010 PHA101", 54, 75, "PASS", "A", "FIRST"],
      ["011 DEN101", 154, 200, "PASS", "A", "DISTINCTION"], // 77 %
      ["012 DEN101", 99, 200, "FAIL", "F", null], // theory 50 of 100 met, practicals 49
      ["013 NUR101", 22.5, 50, "PASS", "P", "PASS"], // 45 %
      ["013 NUR102", 51, 100, "PASS", "B", "PASS"], // 73.5 of 150 over the year is 49 %
      ["014 NUR101", 22.5, 50, "PASS", "P", null],
      ["014 NUR102", 60, 100, "FAIL", "F", null], // 10 of 25 inside
    ]);
    // The practical alone was sat again; the theory came with it, and the year is no first attempt.
    expect(await read(true)).toEqual([["012 DEN101", 100, 200, "PASS", "B", null]]);
    const counts = async () => Promise.all([db.examMark.count({ where: { schoolId: id } }), db.courseResult.count({ where: { schoolId: id } }), db.membership.count({ where: { schoolId: id } })]);
    const before = await counts();
    expect(await buildMarksPlans(db as never, as)).toMatchObject({ id, made: false, courses: 7, students: 14 });
    expect(await counts()).toEqual(before);
  }, 60_000);

  it("a run of the same marks gives the same rows, so the sample is what the exam cell would have worked out", async () => {
    const m = await db.membership.findFirstOrThrow({ where: { schoolId: id, role: "EXAM_CONTROLLER", user: { email: `${as.tag}.examctrl@zz.test` } }, select: { id: true, userId: true } });
    const ctx = { ...made[0]!.ctx("ctrl"), schoolId: id, membershipId: m.id, user: { ...made[0]!.ctx("ctrl").user, id: m.userId } } as ActiveContext;
    for (const s of await db.examSession.findMany({ where: { schoolId: id }, orderBy: { createdAt: "asc" }, select: { id: true } })) {
      const published = await db.resultRun.findFirstOrThrow({ where: { sessionId: s.id, status: "PUBLISHED" }, select: { id: true } });
      const again = (await runResults(ctx, s.id, "ZZ the same marks once more")).id!;
      const rows = async (runId: string) => {
        const [courses, terms] = await Promise.all([db.courseResult.findMany({ where: { runId }, orderBy: [{ studentMembershipId: "asc" }, { courseId: "asc" }] }), db.termResult.findMany({ where: { runId }, orderBy: { studentMembershipId: "asc" } })]);
        return [...courses.map((r) => ({ ...r, id: "", runId: "", partsJson: JSON.parse(r.partsJson!) as unknown })), ...terms.map((r) => ({ ...r, id: "", runId: "" }))];
      };
      expect(await rows(again)).toEqual(await rows(published.id));
      expect(await problemsOfParts(id)).toEqual([]);
      await db.resultRun.delete({ where: { id: again } });
    }
  }, 60_000);

  it("the audit names each stored copy that no longer agrees with what it was made of", async () => {
    const r = await db.courseResult.findFirstOrThrow({ where: { schoolId: id, courseId: (await db.course.findFirstOrThrow({ where: { schoolId: id, code: "DEN101" } })).id, run: { session: { kind: "SUPPLEMENTARY" } } } });
    const first = await db.courseResult.findFirstOrThrow({ where: { schoolId: id, courseId: r.courseId, studentMembershipId: r.studentMembershipId, runId: { not: r.runId } } });
    const mark = await db.examMark.findFirstOrThrow({ where: { sessionId: (await db.resultRun.findUniqueOrThrow({ where: { id: r.runId } })).sessionId } });
    const spoilt = async (write: () => Promise<unknown>, back: () => Promise<unknown>) => {
      await write();
      const said = (await problemsOfParts(id)).map((p) => `${p.level} ${p.text}`).join("\n");
      await back();
      return said;
    };
    const parts = JSON.parse(r.partsJson!) as { parts: { key: string; milli: number }[] };
    const typed = JSON.parse(mark.partsJson!) as Record<string, { matched: boolean }>;
    const keep = <T extends { id: string }>(row: T, field: keyof T) => () => (row === (r as unknown) || row === (first as unknown) ? db.courseResult : (db.examMark as never as typeof db.courseResult)).update({ where: { id: row.id }, data: { [field]: row[field] } as never });
    expect(await spoilt(() => db.courseResult.update({ where: { id: r.id }, data: { externalMilli: r.externalMilli! + 1000 } }), keep(r, "externalMilli"))).toContain("FAIL");
    expect(await spoilt(() => db.courseResult.update({ where: { id: r.id }, data: { grade: "A" } }), keep(r, "grade"))).toContain("grade");
    // A carried mark that is not the one of the run it names.
    expect(await spoilt(() => db.courseResult.update({ where: { id: r.id }, data: { partsJson: JSON.stringify({ ...parts, parts: parts.parts.map((p) => (p.key === "TH" ? { ...p, milli: p.milli + 1000 } : p.key === "VV" ? { ...p, milli: p.milli - 1000 } : p)) }) } }), keep(r, "partsJson"))).toContain("carried");
    expect(await spoilt(() => db.examMark.update({ where: { id: mark.id }, data: { partsJson: JSON.stringify({ PR: { ...typed.PR, matched: false } }) } }), keep(mark, "partsJson"))).toContain("matched");
    const term = await db.termResult.findFirstOrThrow({ where: { runId: first.runId, cls: "FIRST" } });
    expect(await spoilt(() => db.termResult.update({ where: { id: term.id }, data: { cls: "DISTINCTION" } }), () => db.termResult.update({ where: { id: term.id }, data: { cls: "FIRST" } }))).toContain("class");
    expect(await problemsOfParts(id)).toEqual([]);
  }, 60_000);
});

describe("the same marks, by a table and by the scheme, from the office's desk to the grade card", () => {
  /** 20 of 25 in the term work and 20 of 25 in the practical is 80 %; by the scheme the paper's 20 is of 70. */
  const PRACTICAL = planOf(["TW", "Term work", IN, 25, 40, "TERM_WORK"], ["PR", "Practical", EX, 25, 40, "PRACTICAL"]);
  let c: College;
  beforeAll(async () => {
    c = await college("Walk", { students: 1 });
  }, 120_000);

  it("40 of 50 passes by the table, 28.57 % in the paper fails by the scheme, and the student's page and the card say which", async () => {
    const [admin, hod, teacher] = [await member(c, "office", "ADMIN"), await member(c, "head", "HOD"), await member(c, "teacher", "FACULTY")];
    const s = c.students[0]!;
    const { departmentId } = await db.programme.findUniqueOrThrow({ where: { id: c.programmeId } });
    await db.department.update({ where: { id: departmentId }, data: { hodMembershipId: hod.membershipId } });
    for (const x of [hod, teacher]) await db.departmentFaculty.create({ data: { schoolId: c.id, membershipId: x.membershipId!, departmentId } });
    const [lab, paper] = [await course(c, null), await course(c, null)];
    // The office types the table; the course beside it stays with the scheme's 30 and 70.
    const row = await db.course.findUniqueOrThrow({ where: { id: lab.id } });
    await saveCourse(admin, { id: lab.id, schemeId: row.schemeId, code: row.code, name: row.name, semester: 1, creditsL: 3, creditsT: 0, creditsP: 0, kind: "CORE", outcomes: [], marksPlan: PRACTICAL } as never);
    for (const [k, max] of [[lab, 25], [paper, 30]] as const) {
      await db.courseOffering.update({ where: { id: k.offering }, data: { facultyMembershipId: teacher.membershipId } });
      await db.courseRegistration.create({ data: { schoolId: c.id, termId: c.term, offeringId: k.offering, studentMembershipId: s, kind: "CORE", status: "REGISTERED" } });
      const { id } = await saveComponent(teacher, k.offering, { name: "ZZ Journal", kind: "UNIT_TEST", maxMarks: max, weight: max, coCodes: [] });
      await saveInternalMarks(teacher, k.offering, { componentId: id, entries: [{ studentMembershipId: s, marks: 20 }] });
      await moderateComponent(hod, id);
      expect(await lockInternal(hod, k.offering)).toEqual({ changed: true });
    }
    const session = await c.session("ZZ Walk", { students: [s], courses: [lab, paper].map((k) => ({ courseId: k.id, kind: "REGULAR" as const })) });
    for (const by of ["ctrl", "ctrl2"] as const) {
      await enterMarks(c.ctx(by), session, { courseId: lab.id, entries: [{ studentMembershipId: s, marks: 20, absent: false, partKey: "PR" }] });
      await enterMarks(c.ctx(by), session, { courseId: paper.id, entries: [{ studentMembershipId: s, marks: 20, absent: false }] });
    }
    const run = await out(c, session);
    const view = (await resultsView(c.ctx("ctrl"), session, run)).rows[0]!;
    expect([lab, paper].map((k) => view.courses.find((x) => x.courseId === k.id)!).map((x) => [x.totalMilli / 1000, x.maxMilli / 1000, x.status])).toEqual([[40, 50, "PASS"], [40, 100, "ATKT"]]);
    who.ctx = c.ctx("ctrl");
    const { default: ResultsPage } = await import("@/app/(app)/exam-cell/sessions/[sessionId]/results/page");
    const desk = text(await html(await ResultsPage({ params: Promise.resolve({ sessionId: session }), searchParams: Promise.resolve({}) })));
    for (const page of [desk, await minePage(c.ctx("s1"))]) {
      expect(page).toContain("40 / 50");
      expect(page).toContain("Practical 20 of 25, passed");
      expect(page).toContain("40 / 100");
    }
    const issued = await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: s, sessionId: session });
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await getDocument({ data: new Uint8Array(await renderExamDocumentPdf(await documentForPdf(c.ctx("ctrl"), issued.id!), t, "http://localhost")), verbosity: 0 }).promise;
    const words = (await (await pdf.getPage(1)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" ").replace(/\s+/g, " ");
    expect(words).toContain(lab.code);
    expect(words).toMatch(/Practical 20 of 25, passed/);
    expect(words).toMatch(/40 (of|\/) 50/);
  }, 60_000);
});

describe("a college with no table of its own", () => {
  let c: College;
  const S = (params: Record<string, string> = {}) => ({ searchParams: Promise.resolve(params) });
  let published = "";
  const pages: Record<string, () => Promise<React.ReactNode>> = {};
  /** The page with the tables shut, as it was, and open. */
  const both = async (page: () => Promise<React.ReactNode>) => {
    const read = [];
    for (const open of [false, null]) {
      gate.open = open;
      read.push(await html(await page()));
    }
    return read as [string, string];
  };
  beforeAll(async () => {
    c = await college("Plain", { students: 3 });
    const [s1, s2] = c.students as [string, string];
    published = await c.session("ZZ Out", { students: [s1, s2] });
    for (const [s, courseId, m] of [[s1, c.c1, 30_000], [s1, c.c2, 45_500], [s2, c.c1, 20_000], [s2, c.c2, null]] as const) await c.mark(published, courseId, s, m);
    await out(c, published);
    const draft = await c.session("ZZ Draft", { students: [s1], courses: [{ courseId: c.c1, kind: "REGULAR" }] });
    await c.mark(draft, c.c1, s1, 50_000);
    await runResults(c.ctx("ctrl"), draft);
    // An old paper long past its last day, with a session taking forms.
    await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: s1, courseId: c.c1, status: "OPEN", firstFailedAt: new Date("2010-01-10T06:00:00Z"), firstFailedSessionId: "zz-gap-markdemo-old", attempts: 1 } });
    const forms = await c.session("ZZ Forms", { status: "FORMS", students: [s1] });
    const session = (id: string) => ({ params: Promise.resolve({ sessionId: id }), ...S() });
    pages["the session's forms"] = async () => (await import("@/app/(app)/exam-cell/sessions/[sessionId]/page")).default(session(forms));
    pages["a published session"] = async () => (await import("@/app/(app)/exam-cell/sessions/[sessionId]/page")).default(session(published));
    pages["its marks"] = async () => (await import("@/app/(app)/exam-cell/sessions/[sessionId]/marks/page")).default({ params: Promise.resolve({ sessionId: draft }), searchParams: Promise.resolve({ courseId: c.c1 }) } as never);
    pages["its results"] = async () => (await import("@/app/(app)/exam-cell/sessions/[sessionId]/results/page")).default(session(published));
    pages["a first draft's results"] = async () => (await import("@/app/(app)/exam-cell/sessions/[sessionId]/results/page")).default(session(draft));
    pages["after the results"] = async () => (await import("@/app/(app)/exam-cell/after/page")).default(S() as never);
    pages["the exam cell"] = async () => (await import("@/app/(app)/exam-cell/page")).default(S() as never);
    pages["the student's exams"] = async () => MyExamsView({ data: await myExams(c.ctx("s1")), t, locale: "en", back: "/student/exams", title: "ZZ" });
  }, 120_000);
  afterAll(() => {
    gate.open = null;
  });

  it("reads every page of the exam cell and the student's exactly as before, the first publication and the old papers among them", async () => {
    who.ctx = c.ctx("ctrl");
    for (const [name, page] of Object.entries(pages)) {
      const [before, now] = await both(page);
      expect(before.length, name).toBeGreaterThan(400);
      expect(now, name).toBe(before);
    }
  }, 60_000);

  it("has the way to the fields and what it opens more on the office's programmes page, and nobody else has it", async () => {
    const { default: ProgrammesPage } = await import("@/app/(app)/admin/academics/programmes/page");
    who.ctx = await member(c, "office", "ADMIN");
    // The ids React numbers by place are not words, and move by one.
    const [before, now] = (await both(() => ProgrammesPage(S()))).map((x) => x.replace(/_R_[a-z0-9]+_/g, "_R_")) as [string, string];
    expect(now.replace(/<div class="[^"]*text-sm"><a [^>]*href="\/admin\/academics\/programmes\?marks=1#marks"[^>]*>[^<]*<\/a><p [^>]*>[^<]*<\/p><\/div>/, "")).toBe(before);
    expect(now).not.toBe(before);
    expect(now).toContain("Set a course&#x27;s own parts and pass marks");
    gate.open = null;
    expect(await html(await ProgrammesPage(S({ marks: "1" })))).toContain("Marks for each course");
    who.ctx = c.ctx("principal");
    const [headBefore, headNow] = await both(() => ProgrammesPage(S()));
    expect(headNow).toBe(headBefore);
    expect(await html(await ProgrammesPage(S({ marks: "1" })))).toBe(headBefore);
  }, 60_000);

  it("its published results read the same, figure for figure, and a run of the same marks gives the same rows", async () => {
    const read = async () => JSON.stringify([await resultsView(c.ctx("ctrl"), published), await resultsCsv(c.ctx("ctrl"), published)]);
    gate.open = false;
    const before = await read();
    const rows = async (runId: string) => (await db.courseResult.findMany({ where: { runId }, orderBy: [{ studentMembershipId: "asc" }, { courseId: "asc" }] })).map((r) => ({ ...r, id: "", runId: "" }));
    const first = await rows((await db.resultRun.findFirstOrThrow({ where: { sessionId: published } })).id);
    gate.open = null;
    expect(await read()).toBe(before);
    expect(first.map((r) => [r.totalMilli, r.status, r.partsJson])).toEqual(expect.arrayContaining([[50_000, "PASS", null], [65_500, "PASS", null], [40_000, "ATKT", null], [20_000, "ABSENT", null]]));
    const again = (await runResults(c.ctx("ctrl"), published, "ZZ worked again")).id!;
    expect(await rows(again)).toEqual(first);
    await db.resultRun.delete({ where: { id: again } });
  }, 60_000);
});
