/**
 * EXAM-01 and EXAM-04, corrections and grace by examination part: grace stands on a part the examination gives and never on
 * the college's own marks, a corrected mark leaves the other parts as they stand, a mark carried from an earlier session is
 * not touched here, and grace already approved goes along or falls away by the course's own table. A course without a table
 * goes as before (the ta-college-exam-cell suites hold that path; two cases here stand beside them).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActiveContext } from "@/lib/session";

vi.mock("@/lib/marks-plan", async (original) => ({ ...(await original<object>()), MARKS_PLAN_OPEN: true }));
vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast: () => undefined }) }));
const as = vi.hoisted(() => ({ ctx: null as ActiveContext | null }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<object>()), requireRole: async () => as.ctx, requireApiUser: async () => as.ctx }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined }));

import { decisionsQuerySchema, examMarksSheetSchema, marksPlanSchema, resultPartsSchema, type GivenBy, type MarksPlan, type PartMarks } from "@edulink/contracts";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import { listDecisions } from "@/lib/decision-log";
import { examCellHome, sessionView } from "@/lib/exam-cell";
import { decideRevaluation } from "@/lib/exam-cell-after";
import { coursesOf, lockedInternalsFor } from "@/lib/exam-cell-academics";
import { correctMark, decideGrace, graceCarry, newVersion, proposeGrace } from "@/lib/exam-cell-marks";
import { carriedParts } from "@/lib/marks-carry";
import { courseVerdict, judgeByPlan, readPartMarks } from "@/lib/marks-plan";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

type P = [key: string, givenBy: GivenBy, max: number, minPercent: number | null, head?: string];
const IN = "COLLEGE" as const;
const EX = "EXAMINATION" as const;
const planOf = (parts: P[], heads: Record<string, number> = {}): MarksPlan =>
  marksPlanSchema.parse({ parts: parts.map(([key, givenBy, max, min, head = null]) => ({ key, name: `ZZ ${key}`, short: key, kind: "WRITTEN", head, givenBy, max, minPercent: min })), heads: Object.entries(heads).map(([key, min]) => ({ key, name: `ZZ ${key}`, minPercent: min })), minPercent: null, resit: "PARTS" });
/** The diploma's theory: 30 inside and 70 in the paper, 40 of the 100 to pass; the practical is the college's own. */
const DIPLOMA = planOf([["FATH", IN, 30, null, "T"], ["SATH", EX, 70, null, "T"], ["FAPR", IN, 25, 40]], { T: 40 });
const THREE = planOf([["IN", IN, 30, 40], ["TH", EX, 70, 40], ["PR", EX, 25, 40]]);
const WORK = planOf([["TW", IN, 25, 40], ["OR", IN, 25, 40]]);

let c: College;
let other: College;
let n = 0;

/** A course of the college with its own table and, by part, every student's marks from the college. */
async function course(plan: MarksPlan | null, inside: Record<string, number>): Promise<string> {
  const id = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `ZGM${(n += 1)}${c.suffix}`, name: `ZZ Mending ${n}`, semester: 1, creditsL: 3, marksPlan: plan && JSON.stringify(plan) }, select: { id: true } })).id;
  const offeringId = (await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId: id }, select: { id: true } })).id;
  const sum = Object.values(inside).reduce((a, x) => a + x, 0);
  const parts = Object.fromEntries(Object.entries(inside).map(([k, v]) => [k, v * 100]));
  await db.internalLock.create({ data: { schoolId: c.id, offeringId, termId: c.term, outOf: 30, totalsJson: JSON.stringify(c.students.map((studentMembershipId) => ({ studentMembershipId, totalHundredths: sum * 100, ...(plan ? { parts } : {}) }))), lockedByUserId: c.user.ctrl! } });
  return id;
}
/** What two people typed and agreed on, by part; null is an absence. */
const typed = (m: Record<string, number | null>): PartMarks => {
  const entry = (v: number | null, by: string) => ({ milli: v === null ? null : v * 1000, absent: v === null, byUserId: by, at: "2026-12-01T05:00:00.000Z" });
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { entry1: entry(v, c.user.ctrl!), entry2: entry(v, c.user.ctrl2!), milli: v === null ? null : v * 1000, absent: v === null, matched: true, graceMilli: 0 }]));
};
async function mark(sessionId: string, courseId: string, studentMembershipId: string, m: Record<string, number | null>) {
  const got = Object.values(m).filter((v): v is number => v !== null);
  await db.examMark.create({ data: { schoolId: c.id, sessionId, courseId, studentMembershipId, externalMilli: got.length ? got.reduce((a, x) => a + x, 0) * 1000 : null, absent: got.length === 0, matched: true, source: "DOUBLE_ENTRY", version: 1, enteredByUserId: c.user.ctrl!, partsJson: JSON.stringify(typed(m)) } });
}
const session = (name: string, status = "ASSESSMENT") => c.session(name, { students: [], courses: [], status });
/** A published result of the session, so that its marks change by a correction. */
const publish = (sessionId: string, on = "2026-12-10") => db.resultRun.create({ data: { schoolId: c.id, sessionId, number: 1, status: "PUBLISHED", computedAt: new Date(`${on}T05:00:00Z`), publishedAt: new Date(`${on}T06:00:00Z`), computedByUserId: c.user.ctrl! }, select: { id: true } });
const versions = async (sessionId: string, courseId: string, student: string) => (await db.examMark.findMany({ where: { sessionId, courseId, studentMembershipId: student }, orderBy: { version: "asc" } })).map((r) => ({ ...r, parts: readPartMarks(r.partsJson) }));
const latest = async (...a: Parameters<typeof versions>) => (await versions(...a)).at(-1)!;
/** Mark and grace of each part, as they stand. */
const standing = (r: { parts: PartMarks | null }) => Object.fromEntries(Object.entries(r.parts ?? {}).map(([k, p]) => [k, [p.milli === null ? null : p.milli / 1000, p.graceMilli / 1000]]));
/** The course as a run would judge it now. */
async function judged(sessionId: string, courseId: string, student: string) {
  const facts = (await coursesOf(c.id, [courseId])).get(courseId)!;
  const [lock, carry, row] = [(await lockedInternalsFor(c.id, [courseId])).get(`${student}|${courseId}`) ?? null, (await carriedParts(c.id, sessionId, [{ studentMembershipId: student, courseId }])).get(`${student}|${courseId}`), await latest(sessionId, courseId, student)];
  return courseVerdict(facts, { row, lock, carried: carry?.carried });
}
const ask = (sessionId: string, courseId: string, student: string, marks: number, partKey?: string, rule: "TO_PASS" | "TO_CLASS" = "TO_PASS") => proposeGrace(c.ctx("ctrl"), sessionId, { courseId, studentMembershipId: student, marks, rule, reason: "ZZ ordinance", ...(partKey ? { partKey } : {}) });
const approve = async (asked: ReturnType<typeof ask>) => decideGrace(c.ctx("principal"), (await asked).id!, { approve: true });
const correct = (sessionId: string, courseId: string, student: string, marks: number | null, partKey?: string) => correctMark(c.ctx("ctrl"), sessionId, { courseId, studentMembershipId: student, marks, absent: marks === null, reason: "ZZ re-totalled", ...(partKey ? { partKey } : {}) });

beforeAll(async () => {
  [c, other] = await Promise.all([makeCollege("GapMending", { graceMaxPerSession: 6 }), makeCollege("GapMendingB")]);
}, 120_000);
afterAll(async () => {
  for (const x of [c, other]) if (x) await x.drop();
  await db.$disconnect();
}, 120_000);

describe("grace on an examination part", () => {
  it("12 inside and 26 in the paper is 38: two marks make 40, a pass, and stand on the paper; one is not enough, and the college's practical takes none", async () => {
    const [s1] = c.students as [string];
    const [k, s] = [await course(DIPLOMA, { FATH: 12, FAPR: 20 }), await session("ZZ Diploma")];
    await mark(s, k, s1, { SATH: 26 });
    expect((await judged(s, k, s1)).passed).toBe(false);
    expect(await refusalOf(ask(s, k, s1, 2, "FAPR"))).toEqual({ key: "examCell.refusePartCollege", status: 422, vars: { part: "ZZ FAPR" } });
    expect(await refusalOf(ask(s, k, s1, 2, "NONE"))).toMatchObject({ key: "examCell.refuseFixPartUnknown", status: 422 });
    expect(await refusalOf(ask(s, k, s1, 1))).toMatchObject({ key: "examCell.refuseGraceNotNeeded" });
    expect(await db.examGrace.count({ where: { sessionId: s } })).toBe(0);
    // A course with one examination part needs no name, as an older phone sends none.
    const id = (await ask(s, k, s1, 2)).id!;
    expect(await db.examGrace.findUniqueOrThrow({ where: { id } })).toMatchObject({ partKey: "SATH", graceMilli: 2_000, status: "PROPOSED" });
    expect(await latest(s, k, s1)).toMatchObject({ version: 1, graceMilli: 0 });

    // The principal reads which part it is for, before and after deciding.
    const home = await examCellHome(c.ctx("principal"));
    expect(home.graceWaiting.find((g) => g.id === id)).toMatchObject({ partName: "ZZ SATH", marks: 2 });
    await decideGrace(c.ctx("principal"), id, { approve: true });
    const now = await latest(s, k, s1);
    expect(now).toMatchObject({ version: 2, source: "GRACE", externalMilli: 26_000, graceMilli: 2_000, matched: true, absent: false });
    expect(now.parts).toEqual({ SATH: { ...typed({ SATH: 26 }).SATH, graceMilli: 2_000 } });
    expect(await judged(s, k, s1)).toMatchObject({ passed: true, graceMilli: 2_000, totalMilli: 60_000 });
    expect((await sessionView(c.ctx("ctrl"), s)).graces).toMatchObject([{ id, partName: "ZZ SATH", status: "APPROVED" }]);
    const code = (await db.course.findUniqueOrThrow({ where: { id: k } })).code;
    const log = await listDecisions(c.ctx("principal"), decisionsQuerySchema.parse({}));
    expect(JSON.stringify(log)).toContain(`in ${code} (ZZ SATH).`);
  });

  it("several examination parts: a request that names none is refused and names them, and writes nothing", async () => {
    const [s1] = c.students as [string];
    const [k, s] = [await course(THREE, { IN: 14 }), await session("ZZ Which")];
    await mark(s, k, s1, { TH: 26, PR: 20 });
    const which = { key: "examCell.refuseFixPartNeeded", status: 422, vars: { parts: "ZZ TH, ZZ PR" } };
    expect(await refusalOf(ask(s, k, s1, 2))).toEqual(which);
    await publish(s);
    expect(await refusalOf(correct(s, k, s1, 40))).toEqual(which);
    expect([await db.examGrace.count({ where: { sessionId: s } }), (await versions(s, k, s1)).length]).toEqual([0, 1]);
    // A course whose marks all come from the college has nothing here to change.
    const work = await course(WORK, { TW: 9, OR: 15 });
    const college = { key: "examCell.refusePartCollege", vars: { part: "ZZ TW" } };
    expect([await refusalOf(ask(s, work, s1, 1)), await refusalOf(ask(s, work, s1, 1, "TW"))]).toMatchObject([college, college]);
  });

  it("the limits count every part together: 3 carried and 3 now are 6 in one course where 5 is the most; 4 and 3 are 7 in a session of 6", async () => {
    const [s1, s2] = c.students as [string, string];
    const k = await course(THREE, { IN: 14 });
    const may = await session("ZZ May grace", "PUBLISHED");
    const v = judgeByPlan(THREE, { IN: { milli: 14_000, absent: false, graceMilli: 0, carriedFrom: null }, TH: { milli: 26_000, absent: false, graceMilli: 3_000, carriedFrom: null }, PR: { milli: 5_000, absent: false, graceMilli: 0, carriedFrom: null } }, (await coursesOf(c.id, [k])).get(k)!.rules, []);
    const run = (await publish(may, "2026-06-10")).id;
    await db.courseResult.create({ data: { schoolId: c.id, runId: run, studentMembershipId: s1, courseId: k, creditsTenths: 30, totalMilli: v.totalMilli, maxMilli: v.maxMilli, grade: "F", pointsTenths: 0, status: "FAIL", partsJson: JSON.stringify(resultPartsSchema.parse(v.parts)) } });
    const next = await session("ZZ December grace");
    await mark(next, k, s1, { PR: 7 });
    expect(await refusalOf(ask(next, k, s1, 3, "PR"))).toEqual({ key: "examCell.refuseGraceCap", status: 422, vars: { max: 5 } });
    await db.examMark.updateMany({ where: { sessionId: next }, data: { externalMilli: 8_000, partsJson: JSON.stringify(typed({ PR: 8 })) } });
    await approve(ask(next, k, s1, 2, "PR"));
    expect(await judged(next, k, s1)).toMatchObject({ passed: true, graceMilli: 5_000 });

    const [a, b, s] = [await course(THREE, { IN: 14 }), await course(THREE, { IN: 14 }), await session("ZZ Two courses")];
    await mark(s, a, s2, { TH: 24, PR: 20 });
    await mark(s, b, s2, { TH: 40, PR: 7 });
    await ask(s, a, s2, 4, "TH");
    expect(await refusalOf(ask(s, b, s2, 3, "PR"))).toEqual({ key: "examCell.refuseGraceCap", status: 422, vars: { max: 6 } });
  });

  it("no marks from the college yet: whether grace would pass the course cannot be said; an absent part takes none", async () => {
    const [s1, s2] = c.students as [string, string];
    const [k, s] = [await course(THREE, { IN: 14 }), await session("ZZ No lock")];
    await mark(s, k, s1, { TH: 26, PR: null });
    expect(await refusalOf(ask(s, k, s1, 2, "PR", "TO_CLASS"))).toMatchObject({ key: "examCell.refuseNoMark" });
    await db.internalLock.deleteMany({ where: { schoolId: c.id, offering: { courseId: k } } });
    await mark(s, k, s2, { TH: 26, PR: 20 });
    expect(await refusalOf(ask(s, k, s2, 2, "TH"))).toMatchObject({ key: "examCell.refuseInternalsMissing" });
  });

  it("a proposal written over while it waits goes to the part it names last", async () => {
    const [s1] = c.students as [string];
    const [k, s] = [await course(THREE, { IN: 14 }), await session("ZZ Again")];
    await mark(s, k, s1, { TH: 50, PR: 20 });
    const first = await ask(s, k, s1, 2, "TH", "TO_CLASS");
    expect((await ask(s, k, s1, 1, "PR", "TO_CLASS")).id).toBe(first.id);
    await decideGrace(c.ctx("principal"), first.id!, { approve: true });
    expect(standing(await latest(s, k, s1))).toEqual({ TH: [50, 0], PR: [20, 1] });
  });
});

describe("a correction of one part", () => {
  it("changes that part in a new version, keeps the others whole with who typed them, and leaves the first version as it was", async () => {
    const [s1] = c.students as [string];
    const [k, s] = [await course(THREE, { IN: 14 }), await session("ZZ One part")];
    await mark(s, k, s1, { TH: 30, PR: 9 });
    await publish(s);
    expect(await refusalOf(correct(s, k, s1, 26, "PR"))).toEqual({ key: "examCell.refuseMarksRange", status: 422, vars: { max: 25 } });
    expect(await refusalOf(correct(s, k, s1, 14, "IN"))).toEqual({ key: "examCell.refusePartCollege", status: 422, vars: { part: "ZZ IN" } });
    await correct(s, k, s1, 12, "PR");
    const [before, now] = await versions(s, k, s1);
    expect(before).toMatchObject({ version: 1, externalMilli: 39_000, parts: typed({ TH: 30, PR: 9 }) });
    expect(now).toMatchObject({ version: 2, source: "CORRECTION", reason: "ZZ re-totalled", externalMilli: 42_000, absent: false, matched: true });
    expect(now!.parts).toEqual({ TH: typed({ TH: 30 }).TH, PR: { ...typed({ PR: 9 }).PR, milli: 12_000 } });
    expect(await judged(s, k, s1)).toMatchObject({ passed: true, externalMilli: 42_000, totalMilli: 56_000 });
    // Absent in one part is absent there alone; absent in every part is absent.
    await correct(s, k, s1, null, "PR");
    expect(await latest(s, k, s1)).toMatchObject({ externalMilli: 30_000, absent: false, parts: { TH: { milli: 30_000 }, PR: { milli: null, absent: true } } });
    await correct(s, k, s1, null, "TH");
    expect(await latest(s, k, s1)).toMatchObject({ externalMilli: null, absent: true });
    await correct(s, k, s1, 31, "TH");
    expect(await latest(s, k, s1)).toMatchObject({ externalMilli: 31_000, absent: false, version: 5 });
  });

  it("a part carried from May takes neither correction nor grace in December, and the part sat is corrected beside it", async () => {
    const [s1] = c.students as [string];
    const [k, may] = [await course(THREE, { IN: 14 }), await session("ZZ May", "PUBLISHED")];
    const got = (milli: number) => ({ milli, absent: false, graceMilli: 0, carriedFrom: null });
    const v = judgeByPlan(THREE, { IN: got(14_000), TH: got(30_000), PR: got(9_000) }, (await coursesOf(c.id, [k])).get(k)!.rules, []);
    await db.courseResult.create({ data: { schoolId: c.id, runId: (await publish(may, "2026-06-10")).id, studentMembershipId: s1, courseId: k, creditsTenths: 30, totalMilli: v.totalMilli, maxMilli: v.maxMilli, grade: "F", pointsTenths: 0, status: "FAIL", partsJson: JSON.stringify(v.parts) } });
    const december = await session("ZZ December");
    await mark(december, k, s1, { PR: 9 });
    await publish(december);
    const won = { key: "examCell.refuseFixPartCarried", status: 409, vars: { part: "ZZ TH", session: `ZZ May ${c.stamp}` } };
    expect(await refusalOf(correct(december, k, s1, 40, "TH"))).toEqual(won);
    expect(await refusalOf(ask(december, k, s1, 2, "TH"))).toEqual(won);
    await correct(december, k, s1, 12, "PR");
    expect(await latest(december, k, s1)).toMatchObject({ version: 2, externalMilli: 12_000, parts: { PR: { milli: 12_000 } } });
    expect(await judged(december, k, s1)).toMatchObject({ passed: true, externalMilli: 42_000, totalMilli: 56_000 });
  });

  it("approved grace goes along while the course still needs it, and falls away once it passes without it or fails with it", async () => {
    const [s1, s2, s3] = c.students as [string, string, string];
    const [k, s] = [await course(THREE, { IN: 14 }), await session("ZZ Along")];
    for (const x of [s1, s2]) {
      await mark(s, k, x, { TH: 26, PR: 20 });
      await approve(ask(s, k, x, 2, "TH"));
    }
    await mark(s, k, s3, { TH: 40, PR: 20 });
    await approve(ask(s, k, s3, 3, "TH", "TO_CLASS"));
    // The other part changes and the grace stays on its own.
    await correct(s, k, s1, 18, "PR");
    expect(await latest(s, k, s1)).toMatchObject({ graceMilli: 2_000, externalMilli: 44_000 });
    await correct(s, k, s1, 27, "TH");
    expect(standing(await latest(s, k, s1))).toEqual({ TH: [27, 2], PR: [18, 0] });
    // 28 of 70 is a pass by itself.
    await correct(s, k, s1, 28, "TH");
    const off = await latest(s, k, s1);
    expect([standing(off), off.graceMilli, off.externalMilli]).toEqual([{ TH: [28, 0], PR: [18, 0] }, 0, 46_000]);
    expect(off.reason).toBe(`ZZ re-totalled ${en.examCell.graceDroppedNote}`);
    // The practical at 5 of 25 fails the course, so grace to pass makes no pass any more.
    await correct(s, k, s2, 5, "PR");
    expect(standing(await latest(s, k, s2))).toEqual({ TH: [26, 0], PR: [5, 0] });
    // Grace to a class is kept, as without a table.
    await correct(s, k, s3, 45, "TH");
    expect(standing(await latest(s, k, s3))).toEqual({ TH: [45, 3], PR: [20, 0] });
  });

  it("a mark typed before the course had its table counts as its one paper, and gets its part with the correction", async () => {
    const [s1] = c.students as [string];
    const [k, s] = [await course(DIPLOMA, { FATH: 12, FAPR: 20 }), await session("ZZ Before the table")];
    await c.mark(s, k, s1, 20_000);
    await publish(s);
    await correct(s, k, s1, 30);
    expect(await latest(s, k, s1)).toMatchObject({ version: 2, externalMilli: 30_000, parts: { SATH: { milli: 30_000, absent: false, matched: true, graceMilli: 0 } } });
    expect((await judged(s, k, s1)).passed).toBe(true);
  });
});

describe("the new version others write through", () => {
  it("a paper revalued from 26 to 31 moves the sum from 46 to 51 and not the practical; a whole mark for several parts is refused and nothing is decided", async () => {
    const [s1] = c.students as [string];
    const [k, s] = [await course(THREE, { IN: 14 }), await session("ZZ Revalued", "PUBLISHED")];
    await mark(s, k, s1, { TH: 26, PR: 20 });
    const r = await db.revaluation.create({ data: { schoolId: c.id, sessionId: s, courseId: k, studentMembershipId: s1, kind: "REVALUATION" }, select: { id: true } });
    expect(await refusalOf(decideRevaluation(c.ctx("ctrl"), r.id, { outcome: "CHANGED", marks: 51 }))).toMatchObject({ key: "examCell.refuseFixPartNeeded", vars: { parts: "ZZ TH, ZZ PR" } });
    expect([(await db.revaluation.findUniqueOrThrow({ where: { id: r.id } })).status, (await versions(s, k, s1)).length]).toEqual(["ASKED", 1]);
    const carry = await graceCarry(c.id, (await coursesOf(c.id, [k])).get(k)!, s1, s);
    await newVersion(c.id, s, k, s1, c.user.ctrl!, { source: "REVALUATION", reason: "ZZ revalued", parts: { TH: { milli: 31_000 } }, carry });
    const now = await latest(s, k, s1);
    expect([standing(now), now.externalMilli]).toEqual([{ TH: [31, 0], PR: [20, 0] }, 51_000]);
  });

  it("marks by part that cannot be read are not written over", async () => {
    const [s1] = c.students as [string];
    const [k, s] = [await course(DIPLOMA, { FATH: 12, FAPR: 20 }), await session("ZZ Unread")];
    await mark(s, k, s1, { SATH: 30 });
    await publish(s);
    await db.examMark.updateMany({ where: { sessionId: s }, data: { partsJson: "{" } });
    expect(await refusalOf(correct(s, k, s1, 31))).toMatchObject({ key: "examCell.refuseNoMark" });
  });
});

describe("a course without a table, and who may", () => {
  it("goes as before, holds no part, and a part named for it is refused", async () => {
    const [s1] = c.students as [string];
    const s = await session("ZZ Plain");
    await c.mark(s, c.c1, s1, 25_000);
    expect(await refusalOf(ask(s, c.c1, s1, 3, "TH"))).toMatchObject({ key: "examCell.refuseFixPartUnknown" });
    const g = (await ask(s, c.c1, s1, 3)).id!;
    expect(Object.keys((await examCellHome(c.ctx("principal"))).graceWaiting.find((x) => x.id === g)!)).not.toContain("partName");
    await decideGrace(c.ctx("principal"), g, { approve: true });
    await correct(s, c.c1, s1, 34);
    expect((await versions(s, c.c1, s1)).map((v) => [v.version, v.source, v.externalMilli, v.graceMilli, v.partsJson])).toEqual([[1, "DOUBLE_ENTRY", 25_000, 0, null], [2, "GRACE", 25_000, 3_000, null], [3, "CORRECTION", 34_000, 0, null]]);
    expect((await db.examGrace.findUniqueOrThrow({ where: { id: g } })).partKey).toBeNull();
  });

  it("a student, a head and the principal correct and propose nothing, the controller decides nothing, and another college finds nothing", async () => {
    const [s1] = c.students as [string];
    const [k, s] = [await course(THREE, { IN: 14 }), await session("ZZ Who")];
    await mark(s, k, s1, { TH: 26, PR: 20 });
    const g = (await ask(s, k, s1, 2, "TH")).id!;
    await publish(s);
    const change = { courseId: k, studentMembershipId: s1, marks: 40, absent: false, reason: "ZZ no", partKey: "TH" };
    const grace = { courseId: k, studentMembershipId: s1, marks: 2, rule: "TO_PASS" as const, reason: "ZZ no", partKey: "TH" };
    for (const who of [c.ctx("s1"), c.ctx("principal"), { ...c.ctx("ctrl"), role: "HOD" as never }, { ...c.ctx("ctrl"), role: "FACULTY" as never }]) {
      expect(await refusalOf(correctMark(who, s, change)), who.role!).toMatchObject({ key: "access.wrongRoleForThisAction" });
      expect(await refusalOf(proposeGrace(who, s, grace)), who.role!).toMatchObject({ key: "access.wrongRoleForThisAction" });
    }
    for (const who of [c.ctx("ctrl"), c.ctx("s1")]) expect(await refusalOf(decideGrace(who, g, { approve: true }))).toMatchObject({ key: "access.wrongRoleForThisAction" });
    const gone = { key: "access.thatContentNoLongerExists" };
    expect(await refusalOf(correctMark(other.ctx("ctrl"), s, change))).toMatchObject(gone);
    expect(await refusalOf(proposeGrace(other.ctx("ctrl"), s, grace))).toMatchObject(gone);
    expect(await refusalOf(decideGrace(other.ctx("principal"), g, { approve: true }))).toMatchObject(gone);
    // The other college's own session with this college's course.
    const theirs = await other.session("ZZ Theirs", { students: [], courses: [], status: "PUBLISHED" });
    await db.resultRun.create({ data: { schoolId: other.id, sessionId: theirs, number: 1, status: "PUBLISHED", computedByUserId: other.user.ctrl! } });
    expect(await refusalOf(correctMark(other.ctx("ctrl"), theirs, change))).toMatchObject({ key: "examCell.refuseCourse" });
    expect((await versions(s, k, s1)).length).toBe(1);
  });
});

describe("the pages", () => {
  const t = ((k: string, v?: Record<string, unknown>) => (v ? `${k} ${JSON.stringify(v)}` : k)) as never;
  const names = (html: string) => [...html.matchAll(/<(?:input|select)[^>]* name="([^"]+)"/g)].map((m) => m[1]!).filter((x) => !x.startsWith("$"));
  const part = (key: string) => ({ key, name: `ZZ ${key}`, short: key, kind: "WRITTEN", head: null, maxMilli: 70_000, minPercent: 40 });
  type Part = ReturnType<typeof part>;
  const cards = async (parts?: Part[]) => {
    vi.stubGlobal("React", React);
    const { CorrectionCard, GraceCard } = await import("@/components/exam-cell/corrections");
    const rows = [{ studentMembershipId: "m1", name: "ZZ One" }];
    const sheet = { courseId: "k1", published: true, rows, ...(parts ? { parts: examMarksSheetSchema.shape.parts.parse(parts) } : {}) } as never;
    const graces = [{ id: "g1", studentName: "ZZ One", marks: 2, courseCode: "ZZ101", partName: "ZZ TH", status: "APPROVED", decidedAt: null }, { id: "g2", studentName: "ZZ Two", marks: 1, courseCode: "ZZ102", status: "PROPOSED", decidedAt: null }] as never;
    return [React.createElement(CorrectionCard, { t, sessionId: "s1", sheet, rows: rows as never, back: "/b" }), React.createElement(GraceCard, { t, locale: "en", zone: "Asia/Kolkata", sessionId: "s1", graces, sheet, back: "/b" })].map((el) => renderToStaticMarkup(el));
  };

  it("the forms ask for the part where there are several, and not where there is one or no table; a course of college marks alone has neither form", async () => {
    for (const html of await cards([part("TH"), part("PR")])) {
      expect(names(html)).toContain("partKey");
      expect(html).toContain('<option value="PR">ZZ PR</option>');
    }
    for (const parts of [undefined, [part("TH")]]) for (const html of await cards(parts)) expect(names(html)).not.toContain("partKey");
    for (const html of await cards([])) expect(names(html)).toEqual([]);
    const list = (await cards())[1]!;
    expect(list).toContain("ZZ101 (ZZ TH)");
    expect(list).toMatch(/ZZ102&quot;/);
  });

  it("the form's part reaches the mark and the grace, and the principal's list names it", async () => {
    vi.stubGlobal("React", React);
    const [s1] = c.students as [string];
    const [k, s] = [await course(THREE, { IN: 14 }), await session("ZZ Forms")];
    await mark(s, k, s1, { TH: 26, PR: 20 });
    const { correctMarkAction, proposeGraceAction } = await import("@/app/(app)/exam-cell/actions");
    const form = (o: Record<string, string>) => {
      const f = new FormData();
      for (const [key, v] of Object.entries({ sessionId: s, courseId: k, studentMembershipId: s1, reason: "ZZ by the form", back: "/exam-cell", ...o })) f.set(key, v);
      return f;
    };
    as.ctx = c.ctx("ctrl");
    await proposeGraceAction({} as never, form({ marks: "2", rule: "TO_PASS", partKey: "TH" }));
    expect(await db.examGrace.findFirstOrThrow({ where: { sessionId: s } })).toMatchObject({ partKey: "TH" });
    as.ctx = c.ctx("principal");
    const Page = (await import("@/app/(app)/exam-cell/page")).default;
    const code = (await db.course.findUniqueOrThrow({ where: { id: k } })).code;
    expect(renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }))).toContain(`${code} (ZZ TH)`);
    as.ctx = c.ctx("ctrl");
    await publish(s);
    await correctMarkAction({} as never, form({ marks: "22", partKey: "PR" }));
    expect(standing(await latest(s, k, s1))).toEqual({ TH: [26, 0], PR: [22, 0] });
  });

  it("each sentence is there in the three languages", () => {
    for (const d of [en, hi, mr]) for (const k of ["refuseFixPartNeeded", "refuseFixPartUnknown", "refusePartCollege", "refuseFixPartCarried", "partOfExam"]) expect(typeof (d.examCell as Record<string, string>)[k], k).toBe("string");
  });
});
