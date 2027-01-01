/**
 * EXAM-01, EXAM-04, EXAM-11, the arithmetic: a course judged by its own table of marks, what is carried when a student
 * sits again, the class by percentage of marks, a programme finished by its courses, and the last day of an old paper.
 * The figures are worked by hand from the ordinances the design read. A course without a table is judged as before, and
 * all of it stays shut to colleges until every page that reads it is there.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActiveContext } from "@/lib/session";

const shut = vi.hoisted(() => ({ open: false }));
vi.mock("@/lib/marks-plan", async (original) => {
  const real = await original<typeof import("@/lib/marks-plan")>();
  return { ...real, SHIPPED_OPEN: real.MARKS_PLAN_OPEN, get MARKS_PLAN_OPEN() { return shut.open; } };
});

vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast: () => undefined }) }));

import { marksPlanSchema, schemeSaveSchema, type GivenBy, type MarksPlan, type PartKind, type Resit } from "@edulink/contracts";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import { readPassingRules, saveScheme } from "@/lib/academics";
import { coursesOf, internalsFor, lockedInternalsFor } from "@/lib/exam-cell-academics";
import { publishRun, runResults } from "@/lib/exam-cell-marks";
import { backlogLapsed, courseOutcome, gradedBy, gradingTableOf, lastDayOf, mayLapseIfLeft, rulesOf } from "@/lib/exam-cell-rules";
import { carriedParts, failedBefore, paperLimits, sittingKey } from "@/lib/marks-carry";
import * as plans from "@/lib/marks-plan";
import { carryFrom, classByMarks, courseVerdict, finishedByCourses, judgeByPlan, marksByPart, partsToSit, partsWithoutMark, percentOfMarks, type MarksByPart, type SittingKey } from "@/lib/marks-plan";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

type P = [key: string, givenBy: GivenBy, max: number, minPercent: number | null, head?: string | null, kind?: PartKind];
const IN = "COLLEGE" as const;
const EX = "EXAMINATION" as const;
const planOf = (parts: P[], heads: Record<string, number | null>, minPercent: number | null, resit: Resit): MarksPlan =>
  marksPlanSchema.parse({ parts: parts.map(([key, givenBy, max, min, head = null, kind = "WRITTEN"]) => ({ key, name: `ZZ ${key}`, short: key.slice(0, 8), kind, head, givenBy, max, minPercent: min })), heads: Object.entries(heads).map(([key, min]) => ({ key, name: `ZZ ${key}`, minPercent: min })), minPercent, resit });
/** Marks by part; null is an absence. */
const got = (m: Record<string, number | null>, carried: Record<string, number> = {}): MarksByPart =>
  Object.fromEntries([...Object.entries(m).map(([k, v]) => [k, { milli: v === null ? null : v * 1000, absent: v === null, graceMilli: 0, carriedFrom: null }]), ...Object.entries(carried).map(([k, v]) => [k, { milli: v * 1000, absent: false, graceMilli: 0, carriedFrom: { runId: "r1", sessionName: "ZZ May" } }])]);
const GRADES = gradingTableOf(JSON.stringify([["O", 10, 90], ["A", 8, 75], ["B", 7, 60], ["C", 6, 50], ["D", 4, 40], ["F", 0, 0]].map(([grade, points, minPercent]) => ({ grade, points, minPercent }))));
const scheme = (min: number) => rulesOf(JSON.stringify({ minPercentPerCourse: min, atktLimit: 2, totalCredits: 120, internalMax: 30, externalMax: 70 }));
const judge = (plan: MarksPlan, m: MarksByPart, min = 40) => judgeByPlan(plan, m, scheme(min), GRADES);
const RUN = { runId: "r1", sessionName: "ZZ May" };
/** What is carried of these marks when the student sits again, and what is sat. */
const again = (plan: MarksPlan, m: MarksByPart, min = 40, cancelled = false) => {
  const carried = carryFrom(plan, judge(plan, m, min).parts!, RUN, cancelled);
  return { carried: Object.fromEntries(Object.entries(carried).map(([k, v]) => [k, v.milli / 1000])), sit: partsToSit(plan, carried).map((p) => p.key) };
};

const PRACTICAL = planOf([["TW", IN, 25, 40, null, "TERM_WORK"], ["PR", EX, 25, 40, null, "PRACTICAL"]], {}, null, "PARTS");
const PUNE = planOf([["CE", IN, 30, 40], ["ESE", EX, 70, 40]], {}, 40, "PARTS");
const VTU = planOf([["CIE", IN, 50, 40], ["SEE", EX, 50, 35]], {}, 40, "PARTS");
const DIPLOMA = planOf([["FATH", IN, 30, null, "T"], ["SATH", EX, 70, null, "T"], ["FAPR", IN, 25, 40, null, "PRACTICAL"], ["SLA", IN, 25, 40, null, "TERM_WORK"]], { T: 40 }, null, "PARTS");
const BPHARM = planOf([["IN", IN, 30, null], ["ESE", EX, 45, null]], {}, 50, "COURSE");
const BDS = planOf([["W", EX, 70, null, "T"], ["V", EX, 20, null, "T", "VIVA"], ["IT", IN, 10, null, "T"], ["PR", EX, 90, null, "P", "PRACTICAL"], ["IP", IN, 10, null, "P"]], { T: 50, P: 50 }, 0, "HEADS");
const md = (resit: Resit) => planOf([["P1", EX, 100, 40, "T"], ["P2", EX, 100, 40, "T"], ["P3", EX, 100, 40, "T"], ["P4", EX, 100, 40, "T"], ["PR", EX, 300, null, "P", "PRACTICAL"], ["VV", EX, 100, null, "P", "VIVA"]], { T: 50, P: 50 }, 0, resit);
const ANATOMY = planOf([["IN", IN, 25, 50], ["TH", EX, 75, 50]], {}, 50, "COURSE");
const THREE = planOf([["IN", IN, 30, 40], ["TH", EX, 70, 40], ["PR", EX, 25, 40, null, "PRACTICAL"]], {}, 40, "PARTS");

describe("a course judged by its own table", () => {
  it("a practical of 25 and 25: 20 and 20 is 40 of 50, 80 %, a pass; without a table the same 20 is 28.57 % of 70, a fail, by today's own arithmetic", () => {
    expect(judge(PRACTICAL, got({ TW: 20, PR: 20 }))).toMatchObject({ internalMilli: 20_000, externalMilli: 20_000, totalMilli: 40_000, maxMilli: 50_000, grade: "A", pointsTenths: 80, passed: true, absent: false });
    const rules = scheme(40);
    const row = { internalMilli: null, externalMilli: 20_000, absent: false, matched: true, graceMilli: 0, parts: null };
    const without = courseVerdict({ plan: null, rules, table: GRADES }, { row, lock: { milli: 20_000, parts: null } });
    expect(without).toEqual({ internalMilli: 20_000, externalMilli: 20_000, graceMilli: 0, parts: null, ...courseOutcome({ internalMilli: 20_000, externalMilli: 20_000, absent: false, graceMilli: 0 }, rules, GRADES) });
    expect(without).toMatchObject({ totalMilli: 40_000, maxMilli: 100_000, passed: false });
    // The one door gives the same course its table's answer.
    expect(courseVerdict({ plan: PRACTICAL, rules, table: GRADES }, { row, lock: { milli: 20_000, parts: null } })).toMatchObject({ totalMilli: 40_000, maxMilli: 50_000, passed: true });
  });

  it("Pune: 11 of 30 and 60 of 70 fails for the 11; the 60 is carried; then 12, and 28 in the paper, is 40, a pass", () => {
    const first = judge(PUNE, got({ CE: 11, ESE: 60 }));
    expect(first).toMatchObject({ totalMilli: 71_000, passed: false, grade: "F" });
    expect(first.parts!.parts.map((p) => [p.key, p.met])).toEqual([["CE", false], ["ESE", true]]);
    expect(again(PUNE, got({ CE: 11, ESE: 60 }))).toEqual({ carried: { ESE: 60 }, sit: [] });
    expect(judge(PUNE, got({ CE: 12, ESE: 28 }))).toMatchObject({ totalMilli: 40_000, passed: true, grade: "D" });
  });

  it("Karnataka: 20 and 17.5 meet both parts and make 37.5, a fail; 23 and 17 make 40 and fail on 34 %; 34.9 % is not 35", () => {
    const short = judge(VTU, got({ CIE: 20, SEE: 17.5 }));
    expect(short).toMatchObject({ totalMilli: 37_500, passed: false });
    expect(short.parts!.parts.map((p) => p.met)).toEqual([true, true]);
    expect(short.parts!.met).toBe(false);
    // The total alone fell short: the whole examination is sat again, and 20 then makes 40.
    expect(again(VTU, got({ CIE: 20, SEE: 17.5 }))).toEqual({ carried: {}, sit: ["SEE"] });
    expect(judge(VTU, got({ CIE: 20, SEE: 20 })).passed).toBe(true);
    expect(judge(VTU, got({ CIE: 23, SEE: 17 }))).toMatchObject({ totalMilli: 40_000, passed: false });
    expect(judge(VTU, got({ CIE: 30, SEE: 17.45 })).passed).toBe(false);
  });

  it("a diploma: 12 and 30 pass the theory head on 42; self-learning at 9 fails and at 10 passes, 72 of 150, and no paper is owed", () => {
    const nine = judge(DIPLOMA, got({ FATH: 12, SATH: 30, FAPR: 20, SLA: 9 }));
    expect(nine).toMatchObject({ totalMilli: 71_000, maxMilli: 150_000, passed: false });
    expect(nine.parts!.heads).toEqual([{ key: "T", name: "ZZ T", milli: 42_000, maxMilli: 100_000, minPercent: 40, met: true }]);
    expect(again(DIPLOMA, got({ FATH: 12, SATH: 30, FAPR: 20, SLA: 9 }))).toEqual({ carried: { SATH: 30 }, sit: [] });
    expect(judge(DIPLOMA, got({ FATH: 12, FAPR: 20, SLA: 10 }, { SATH: 30 }))).toMatchObject({ totalMilli: 72_000, passed: true, absent: false, grade: "D" });
  });

  it("pharmacy, half of the total alone: 38 of 75 passes and 37 fails", () => {
    expect(judge(BPHARM, got({ IN: 10, ESE: 28 }))).toMatchObject({ totalMilli: 38_000, maxMilli: 75_000, passed: true, grade: "C" });
    expect(judge(BPHARM, got({ IN: 10, ESE: 27 })).passed).toBe(false);
  });

  it("dentistry: a practical of 49 fails beside a theory of 50, though 99 of 200 asks nothing of the total; medicine: a paper of 39 fails", () => {
    const bds = judge(BDS, got({ W: 33, V: 10, IT: 7, PR: 42, IP: 7 }), 50);
    expect(bds).toMatchObject({ totalMilli: 99_000, maxMilli: 200_000, passed: false });
    expect(bds.parts!.heads.map((h) => h.met)).toEqual([true, false]);
    expect(judge(BDS, got({ W: 33, V: 10, IT: 7, PR: 43, IP: 7 }), 50).passed).toBe(true);
    const papers = (p: number[], pr: number, vv: number) => got({ P1: p[0]!, P2: p[1]!, P3: p[2]!, P4: p[3]!, PR: pr, VV: vv });
    const m = judge(md("COURSE"), papers([39, 60, 60, 60], 200, 60), 50);
    expect(m.passed).toBe(false);
    expect(m.parts!.heads[0]).toMatchObject({ milli: 219_000, met: true });
  });

  it("nursing: 70 in all with 10 of 25 inside fails; English passes on 45 % where its own mark is 40", () => {
    expect(judge(ANATOMY, got({ IN: 10, TH: 60 }), 50)).toMatchObject({ totalMilli: 70_000, passed: false });
    const english = planOf([["TH", EX, 50, 40]], {}, 40, "COURSE");
    expect(judge(english, got({ TH: 22.5 }), 50)).toMatchObject({ passed: true, grade: "D", internalMilli: null });
  });

  it("college marks only: 18 of 25 is 72 %, a pass, with nothing asked of the exam cell", () => {
    const work = planOf([["TW", IN, 25, 40, null, "TERM_WORK"]], {}, null, "PARTS");
    expect(partsToSit(work, {})).toEqual([]);
    expect(courseVerdict({ plan: work, rules: scheme(40), table: GRADES }, { row: null, lock: { milli: 18_000, parts: { TW: 18_000 } } })).toMatchObject({ internalMilli: 18_000, externalMilli: null, totalMilli: 18_000, maxMilli: 25_000, passed: true, absent: false, grade: "B" });
  });

  it("absent in every paper sat now is AB, also beside a carried one; absent in one of two is a fail that says which", () => {
    expect(judge(THREE, got({ IN: 14, TH: null, PR: null }))).toMatchObject({ grade: "AB", absent: true, passed: false, externalMilli: null, totalMilli: 14_000 });
    expect(judge(THREE, got({ IN: 14, PR: null }, { TH: 30 }))).toMatchObject({ grade: "AB", absent: true, externalMilli: 30_000, totalMilli: 44_000 });
    // 20 + 70 of 125 is over every mark but the one not sat, which asks none of its own.
    const viva = planOf([["IN", IN, 30, 40], ["TH", EX, 70, 40], ["VV", EX, 25, null, null, "VIVA"]], {}, 40, "PARTS");
    const one = judge(viva, got({ IN: 20, TH: 70, VV: null }));
    expect(one).toMatchObject({ grade: "F", absent: false, passed: false });
    expect(one.parts!.parts.filter((p) => p.absent).map((p) => p.key)).toEqual(["VV"]);
  });

  it("grace counts for its part, its head and the total: 12 and 26 with 2 is 40; it never lifts a part over its maximum", () => {
    const marks = got({ FATH: 12, SATH: 26, FAPR: 20, SLA: 10 });
    expect(judge(DIPLOMA, marks).passed).toBe(false);
    const graced = judge(DIPLOMA, { ...marks, SATH: { ...marks.SATH!, graceMilli: 2_000 } });
    expect(graced).toMatchObject({ passed: true, externalMilli: 26_000, graceMilli: 2_000, totalMilli: 70_000 });
    expect(graced.parts!.heads[0]).toMatchObject({ milli: 40_000, met: true });
    expect(judge(PRACTICAL, got({ TW: 20, PR: 24 })).totalMilli).toBe(44_000);
    expect(judge(PRACTICAL, { ...got({ TW: 20 }), PR: { milli: 24_000, absent: false, graceMilli: 5_000, carriedFrom: null } })).toMatchObject({ totalMilli: 45_000, graceMilli: 1_000 });
  });

  it("the sums beside the parts are the parts added up", () => {
    for (const [plan, m] of [[THREE, got({ IN: 14, TH: 30, PR: 9 })], [DIPLOMA, got({ FATH: 12, SATH: 30, FAPR: 20, SLA: 9 })], [BDS, got({ W: 33, V: null, IT: 7, PR: 42, IP: 7 })]] as const) {
      const v = judge(plan, m);
      expect(v.parts!.parts.reduce((a, p) => a + (p.milli ?? 0) + p.graceMilli, 0)).toBe(v.totalMilli);
      expect((v.internalMilli ?? 0) + (v.externalMilli ?? 0) + v.graceMilli).toBe(v.totalMilli);
      expect(v.parts!.parts.reduce((a, p) => a + p.maxMilli, 0)).toBe(v.maxMilli);
    }
  });
});

describe("where a part's mark is read", () => {
  const lock = (parts: Record<string, number> | null, milli = 20_000) => ({ milli, parts });
  const row = { internalMilli: null, externalMilli: 45_000, absent: false, matched: true, graceMilli: 0, parts: null };

  it("one figure from before the table counts as the one part, and as nothing where there are several", () => {
    expect(partsWithoutMark(PUNE, marksByPart(PUNE, { row, lock: lock(null) }))).toEqual([]);
    expect(marksByPart(PUNE, { row, lock: lock(null) })).toMatchObject({ CE: { milli: 20_000 }, ESE: { milli: 45_000 } });
    expect(partsWithoutMark(THREE, marksByPart(THREE, { row, lock: lock(null) })).map((p) => p.key)).toEqual(["TH", "PR"]);
    expect(partsWithoutMark(DIPLOMA, marksByPart(DIPLOMA, { row, lock: lock(null) })).map((p) => p.key)).toEqual(["FATH", "FAPR", "SLA"]);
    expect(partsWithoutMark(DIPLOMA, marksByPart(DIPLOMA, { row, lock: lock({ FATH: 12_000, FAPR: 20_000 }) })).map((p) => p.key)).toEqual(["SLA"]);
  });

  it("a part two people have not agreed on has no mark; a carried one stands over what is typed; the university's figure goes before the lock", () => {
    const entry = (milli: number | null, matched: boolean) => ({ entry1: null, entry2: null, milli, absent: false, matched, graceMilli: 0 });
    const typed = { ...row, externalMilli: null, matched: false, parts: { TH: entry(45_000, true), PR: entry(20_000, false) } };
    expect(partsWithoutMark(THREE, marksByPart(THREE, { row: typed, lock: lock(null) })).map((p) => p.key)).toEqual(["PR"]);
    const carried = { TH: { milli: 30_000, graceMilli: 0, from: RUN } };
    expect(marksByPart(THREE, { row: typed, lock: lock(null), carried }).TH).toEqual({ milli: 30_000, absent: false, graceMilli: 0, carriedFrom: RUN });
    expect(marksByPart(PUNE, { row: { ...row, internalMilli: 25_000 }, lock: lock(null) }).CE!.milli).toBe(25_000);
  });
});

describe("what is carried when a student sits again", () => {
  it("a practical of 9, then 12: the theory is carried and 56 of 125 passes; cancelled for malpractice, nothing is carried", () => {
    expect(judge(THREE, got({ IN: 14, TH: 30, PR: 9 }))).toMatchObject({ totalMilli: 53_000, passed: false });
    expect(again(THREE, got({ IN: 14, TH: 30, PR: 9 }))).toEqual({ carried: { TH: 30 }, sit: ["PR"] });
    expect(judge(THREE, got({ IN: 14, PR: 12 }, { TH: 30 }))).toMatchObject({ externalMilli: 42_000, totalMilli: 56_000, passed: true, absent: false });
    expect(again(THREE, got({ IN: 14, TH: 50, PR: 9 }), 40, true)).toEqual({ carried: {}, sit: ["TH", "PR"] });
    expect(again(PUNE, got({ CE: 11, ESE: 60 }), 40, true)).toEqual({ carried: {}, sit: ["ESE"] });
  });

  it("failed parts: a head short though each paper is met is sat again whole, and the head that passed is kept", () => {
    const m = got({ P1: 40, P2: 45, P3: 50, P4: 55, PR: 200, VV: 60 });
    expect(again(md("PARTS"), m, 50)).toEqual({ carried: { PR: 200, VV: 60 }, sit: ["P1", "P2", "P3", "P4"] });
    // One paper under its own mark: that one alone, the head's total being reached.
    expect(again(md("PARTS"), got({ P1: 39, P2: 60, P3: 60, P4: 60, PR: 200, VV: 60 }), 50).sit).toEqual(["P1"]);
  });

  it("failed parts: a paper with no mark of its own, under no head that passed, is sat again beside a failed one", () => {
    const viva = planOf([["TH", EX, 70, 40], ["VV", EX, 25, null, null, "VIVA"]], {}, 40, "PARTS");
    expect(again(viva, got({ TH: 20, VV: 25 }))).toEqual({ carried: {}, sit: ["TH", "VV"] });
  });

  it("failed heads: the head that passed is kept whole; an absence in it is not a pass", () => {
    expect(again(BDS, got({ W: 33, V: 10, IT: 7, PR: 42, IP: 7 }), 50)).toEqual({ carried: { W: 33, V: 10 }, sit: ["PR"] });
    expect(again(BDS, got({ W: 60, V: null, IT: 10, PR: 42, IP: 7 }), 50)).toEqual({ carried: {}, sit: ["W", "V", "PR"] });
  });

  it("the whole course: a passed theory is sat again with the failed practical; failed only inside, nothing is", () => {
    const m = got({ P1: 40, P2: 50, P3: 55, P4: 55, PR: 130, VV: 60 });
    expect(judge(md("COURSE"), m, 50).parts!.heads.map((h) => [h.milli, h.met])).toEqual([[200_000, true], [190_000, false]]);
    expect(again(md("COURSE"), m, 50)).toEqual({ carried: {}, sit: ["P1", "P2", "P3", "P4", "PR", "VV"] });
    expect(again(ANATOMY, got({ IN: 10, TH: 60 }), 50)).toEqual({ carried: { TH: 60 }, sit: [] });
  });

  it("a head of college marks alone that fell short is failed only inside: no paper is owed, whatever the choice; a head with a paper in it is not", () => {
    const work = (resit: Resit, second: GivenBy) => planOf([["TW", IN, 25, null, "W", "TERM_WORK"], ["CP", second, 25, null, "W", "PRACTICAL"], ["TH", EX, 50, null]], { W: 40 }, 40, resit);
    const m = got({ TW: 5, CP: 10, TH: 40 });
    for (const resit of ["PARTS", "HEADS", "COURSE"] as const) expect(again(work(resit, IN), m), resit).toEqual({ carried: { TH: 40 }, sit: [] });
    expect(again(work("COURSE", EX), m)).toEqual({ carried: {}, sit: ["CP", "TH"] });
  });

  it("a mark carried twice keeps the result it was won in", () => {
    const second = judgeByPlan(THREE, got({ IN: 14, PR: null }, { TH: 30 }), scheme(40), GRADES).parts!;
    expect(carryFrom(THREE, second, { runId: "r2", sessionName: "ZZ December" }, false)).toEqual({ TH: { milli: 30_000, graceMilli: 0, from: RUN } });
  });
});

describe("the class by marks, the finish by courses, the last day", () => {
  const DPHARM = rulesOf(JSON.stringify({ minPercentPerCourse: 40, classBy: "PERCENT", percentBands: [{ cls: "PASS", minPercent: 40 }, { cls: "FIRST", minPercent: 60 }], subjectDistinctionPercent: 75 }));
  const rows = [{ studentMembershipId: "s", courseId: "a", kind: "REGULAR", totalMilli: 150_000, maxMilli: 200_000 }, { studentMembershipId: "s", courseId: "b", kind: "REGULAR", totalMilli: 138_000, maxMilli: 200_000 }];
  const first = { sessionKind: "REGULAR", status: "PASS", failedBefore: new Set<SittingKey>() };

  it("72 % in all is a first class and no distinction; 150 of 200 in one subject is a distinction in it alone", () => {
    expect(classByMarks(rows, first, DPHARM)).toEqual({ percentMilli: 72_000, cls: "FIRST", distinctions: ["a"] });
    expect(percentOfMarks([])).toBeNull();
    // An old paper sat beside them is not part of the session's percentage.
    expect(classByMarks([...rows, { studentMembershipId: "s", courseId: "c", kind: "BACKLOG", totalMilli: 40_000, maxMilli: 100_000 }], first, DPHARM).percentMilli).toBe(72_000);
  });

  it("not on a supplementary, not on a year repeated, not where a subject is failed; and never for a programme by the average", () => {
    const none = { percentMilli: 72_000, cls: null, distinctions: [] };
    expect(classByMarks(rows, { ...first, sessionKind: "SUPPLEMENTARY" }, DPHARM)).toEqual(none);
    expect(classByMarks(rows, { ...first, failedBefore: new Set([sittingKey(rows[1]!)]) }, DPHARM)).toEqual(none);
    expect(classByMarks(rows, { ...first, status: "ATKT" }, DPHARM)).toEqual(none);
    expect(classByMarks(rows, first, scheme(40))).toEqual({ percentMilli: null, cls: null, distinctions: [] });
  });

  it("a programme without credits is finished with its last core course, its electives passed and no paper open", () => {
    const s = { core: ["a", "b"], electives: ["e"], openBacklogs: 0 };
    expect(finishedByCourses({ ...s, passed: new Set(["a", "e"]) })).toEqual({ done: false, passed: 2, needed: 3 });
    expect(finishedByCourses({ ...s, passed: new Set(["a", "b"]) }).done).toBe(false);
    expect(finishedByCourses({ ...s, passed: new Set(["a", "b", "e"]) }).done).toBe(true);
    expect(finishedByCourses({ ...s, passed: new Set(["a", "b", "e"]), openBacklogs: 1 }).done).toBe(false);
    expect(finishedByCourses({ core: [], electives: [], passed: new Set(), openBacklogs: 0 }).done).toBe(false);
  });

  it("admitted on 17 August 2026 with nine years: 17 August 2035, whenever the paper was failed", () => {
    const limit = { maxYears: 9, admittedOn: "2026-08-17", entryYear: 2026 };
    const [y1, y4] = [new Date("2027-09-20T06:00:00Z"), new Date("2030-09-15T06:00:00Z")];
    expect([lastDayOf(y1, limit), lastDayOf(y4, limit)]).toEqual(["2035-08-17", "2035-08-17"]);
    expect([lastDayOf(y1), lastDayOf(y4)]).toEqual(["2034-09-20", "2037-09-15"]);
    expect([backlogLapsed(y4, "2035-08-17", limit), backlogLapsed(y4, "2035-08-18", limit), backlogLapsed(y4, "2035-08-18")]).toEqual([false, true, false]);
    expect([mayLapseIfLeft(y4, "2034-09-01", limit), mayLapseIfLeft(y4, "2034-09-01")]).toEqual([true, false]);
  });

  it("no years, no day of admission, or a day from an earlier degree here: today's rule; a day early or late in the entry year is its own", () => {
    const failed = new Date("2027-09-20T06:00:00Z");
    for (const limit of [{ maxYears: null, admittedOn: "2026-08-17", entryYear: 2026 }, { maxYears: 9, admittedOn: null, entryYear: 2026 }, { maxYears: 9, admittedOn: "2023-07-10", entryYear: 2026 }]) expect(lastDayOf(failed, limit)).toBe("2034-09-20");
    expect(lastDayOf(failed, { maxYears: 9, admittedOn: "2026-05-20", entryYear: 2026 })).toBe("2035-05-20");
    expect(lastDayOf(failed, { maxYears: 9, admittedOn: "2027-01-05", entryYear: 2026 })).toBe("2036-01-05");
  });
});

describe("the rules a scheme holds", () => {
  it("a scheme that chose neither reads letter for letter as before, so no draft becomes stale", () => {
    const text = `[{"internalMax":30,"externalMax":70,"minInternalPercent":40,"minExternalPercent":40,"minTotalPercent":40,"atktLimit":2,"graceMaxPerCourse":0,"graceMaxPerSession":0,"classBands":[{"cls":"FIRST","minSgpa":6}]},[["P",4,40],["F",0,0]]]`;
    const table = [{ grade: "P", points: 4, minPercent: 40 }, { grade: "F", points: 0, minPercent: 0 }];
    const raw = { minPercentPerCourse: 40, atktLimit: 2, internalMax: 30, externalMax: 70, classBands: [{ cls: "FIRST", minSgpa: 6 }] };
    for (const more of [{}, { classBy: "AVERAGE", finishBy: "CREDITS" }, { subjectDistinctionPercent: 75, percentBands: [{ cls: "FIRST", minPercent: 60 }] }]) expect(gradedBy(rulesOf(JSON.stringify({ ...raw, ...more })), table)).toBe(text);
    expect(gradedBy(rulesOf(JSON.stringify({ ...raw, finishBy: "COURSES" })), table)).not.toBe(text);
    expect(rulesOf(JSON.stringify({ ...raw, classBy: "PERCENT", percentBands: [{ cls: "PASS", minPercent: 40 }, { cls: "FIRST", minPercent: 60 }], subjectDistinctionPercent: 75 }))).toMatchObject({ classBy: "PERCENT", percentBands: [{ cls: "FIRST", minPercent: 60 }, { cls: "PASS", minPercent: 40 }], subjectDistinctionPercent: 75 });
  });
});

describe("in a college", () => {
  let c: College;
  let other: College;
  let admin: ActiveContext;
  const setPlan = (courseId: string, plan: MarksPlan | string | null) => db.course.update({ where: { id: courseId }, data: { marksPlan: plan === null ? null : typeof plan === "string" ? plan : JSON.stringify(plan) } });
  const RULES = { minPercentPerCourse: 40, atktLimit: 2, totalCredits: 120, internalMax: 30, externalMax: 70, minTermCredits: 0, maxTermCredits: 30 };
  const input = (schemeId: string, rules: Record<string, unknown>) => schemeSaveSchema.parse({ id: schemeId, programmeId: c.programmeId, name: `ZZ Verdict ${schemeId}`, effectiveYear: 2026, gradingTable: [{ grade: "A", points: 8, minPercent: 40 }, { grade: "F", points: 0, minPercent: 0 }], passingRules: { ...RULES, ...rules } });
  const rulesIn = async (schemeId: string) => readPassingRules((await db.scheme.findUniqueOrThrow({ where: { id: schemeId }, select: { passingRules: true } })).passingRules);
  const newScheme = async (name: string) => (await db.scheme.create({ data: { schoolId: c.id, programmeId: c.programmeId, name, effectiveYear: 2026, passingRules: JSON.stringify(RULES) }, select: { id: true } })).id;
  const PERCENT = { classBy: "PERCENT", percentBands: [{ cls: "FIRST", minPercent: 60 }, { cls: "PASS", minPercent: 40 }], subjectDistinctionPercent: 75, finishBy: "COURSES" };

  /** A published result of one student in one course by its table, on a day. */
  async function result(session: string, courseId: string, student: string, plan: MarksPlan, marks: MarksByPart, on: string, status?: string): Promise<string> {
    const v = judgeByPlan(plan, marks, scheme(40), GRADES);
    const number = (await db.resultRun.count({ where: { sessionId: session } })) + 1;
    await db.resultRun.updateMany({ where: { sessionId: session, status: "PUBLISHED" }, data: { status: "SUPERSEDED" } });
    return (
      await db.resultRun.create({
        data: { schoolId: c.id, sessionId: session, number, status: "PUBLISHED", computedAt: new Date(`${on}T05:00:00Z`), computedByUserId: c.user.ctrl!, publishedAt: new Date(`${on}T06:00:00Z`), courses: { create: { schoolId: c.id, studentMembershipId: student, courseId, creditsTenths: 30, internalMilli: v.internalMilli, externalMilli: v.externalMilli, graceMilli: v.graceMilli, totalMilli: v.totalMilli, maxMilli: v.maxMilli, grade: v.grade, pointsTenths: v.pointsTenths, status: status ?? (v.passed ? "PASS" : v.absent ? "ABSENT" : "FAIL"), partsJson: JSON.stringify(v.parts) } } },
        select: { id: true },
      })
    ).id;
  }

  beforeAll(async () => {
    [c, other] = await Promise.all([makeCollege("GapVerdict"), makeCollege("GapVerdictB")]);
    const id = (await db.membership.create({ data: { userId: c.user.ctrl2!, schoolId: c.id, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
    admin = { ...c.ctx("ctrl2", "ADMIN"), membershipId: id };
  }, 120_000);
  afterAll(async () => {
    for (const x of [c, other]) if (x) await x.drop();
    await db.$disconnect();
  }, 120_000);

  it("a course gives its table, its maximums are the table's and the scheme's figures stay beside them; the course next to it is as before", async () => {
    await setPlan(c.c1, DIPLOMA);
    const got = await coursesOf(c.id, [c.c1, c.c2]);
    expect(got.get(c.c1)).toMatchObject({ plan: DIPLOMA, rules: { internalMax: 80, externalMax: 70, minTotalPercent: 40 }, schemeRules: { internalMax: 30, externalMax: 70 }, rulesSaved: true });
    const plain = got.get(c.c2)!;
    expect(plain.plan).toBeNull();
    expect(plain.rules).toEqual(plain.schemeRules);
    // A stored table that cannot be read is not graded as if there were none: a run refuses it.
    await setPlan(c.c1, `{"parts":[]}`);
    expect((await coursesOf(c.id, [c.c1])).get(c.c1)).toMatchObject({ plan: null, rulesSaved: false });
    await setPlan(c.c1, null);
  });

  it("the lock gives the figures by part, out of the sum; one made without a table has none", async () => {
    const [s1, s2] = c.students;
    const before = await db.internalLock.findFirstOrThrow({ where: { offeringId: c.o1 } });
    await db.internalLock.update({ where: { id: before.id }, data: { outOf: 80, totalsJson: JSON.stringify([{ studentMembershipId: s1, totalHundredths: 4150, parts: { FATH: 1200, FAPR: 2000, SLA: 950 } }, { studentMembershipId: s2, totalHundredths: 4000 }]) } });
    const locks = await lockedInternalsFor(c.id, [c.c1]);
    expect(locks.get(`${s1}|${c.c1}`)).toEqual({ milli: 41_500, outOf: 80, parts: { FATH: 12_000, FAPR: 20_000, SLA: 9_500 }, lockedAt: before.lockedAt, termId: before.termId });
    expect(locks.get(`${s2}|${c.c1}`)).toMatchObject({ milli: 40_000, parts: null });
    expect((await internalsFor(c.id, [c.c1])).get(`${s1}|${c.c1}`)).toBe(41_500);
    await db.internalLock.update({ where: { id: before.id }, data: { outOf: before.outOf, totalsJson: before.totalsJson } });
  });

  it("the practical of the college's own table is a pass in the run, and the same marks without a table a fail; the drafts still publish", async () => {
    await db.internalLock.updateMany({ where: { schoolId: c.id, offeringId: c.o1 }, data: { outOf: 25 } });
    await setPlan(c.c1, PRACTICAL);
    const session = await c.session("ZZ Practical");
    for (const course of [c.c1, c.c2]) for (const s of c.students) await c.mark(session, course, s, 20_000);
    const run = (await runResults(c.ctx("ctrl"), session)).id!;
    const rows = await db.courseResult.findMany({ where: { runId: run, studentMembershipId: c.students[0]! }, orderBy: { maxMilli: "asc" } });
    expect(rows.map((r) => [r.totalMilli, r.maxMilli, r.status === "PASS"])).toEqual([[40_000, 50_000, true], [40_000, 100_000, false]]);
    // The draft publishes with the table standing. (That the stamp reads the scheme's figures and not the table's is not held here.)
    expect((await publishRun(c.ctx("ctrl"), session, run)).ok).toBe(true);
    await setPlan(c.c1, null);
    await db.internalLock.updateMany({ where: { schoolId: c.id, offeringId: c.o1 }, data: { outOf: 30 } });
  });

  it("the theory won in May is carried to December, stays carried after an absence there, and a passed course carries nothing", async () => {
    const [s1, s2, s3] = c.students as [string, string, string];
    const own = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `ZVT${c.suffix}`, name: "ZZ Three parts", semester: 1, creditsL: 3, marksPlan: JSON.stringify(THREE) }, select: { id: true } })).id;
    const at = (kind: "SUPPLEMENTARY" | "REGULAR", name: string) => c.session(name, { kind, students: [], courses: [] });
    const may = await at("REGULAR", "ZZ May");
    const december = await at("SUPPLEMENTARY", "ZZ December");
    const june = await at("SUPPLEMENTARY", "ZZ June");
    const sitting = (s: string) => ({ studentMembershipId: s, courseId: own });
    const key = sittingKey(sitting(s1));
    const run1 = await result(may, own, s1, THREE, got({ IN: 14, TH: 30, PR: 9 }), "2027-05-20");
    const name = (await db.examSession.findUniqueOrThrow({ where: { id: may }, select: { name: true } })).name;
    const won = { TH: { milli: 30_000, graceMilli: 0, from: { runId: run1, sessionName: name } } };
    expect((await carriedParts(c.id, december, [sitting(s1), sitting(s2), { studentMembershipId: s1, courseId: c.c1 }]))).toEqual(
      new Map([[key, { carried: won, sit: ["PR"], last: { runId: run1, sessionId: may, computedAt: new Date("2027-05-20T05:00:00Z") } }], [sittingKey(sitting(s2)), { carried: {}, sit: ["TH", "PR"], last: null }]]),
    );
    // Absent in December: the result there holds the carried mark, and June reads it, from May still.
    const abs = marksByPart(THREE, { row: { internalMilli: null, externalMilli: null, absent: false, matched: true, graceMilli: 0, parts: { PR: { entry1: null, entry2: null, milli: null, absent: true, matched: true, graceMilli: 0 } } }, lock: { milli: 14_000, parts: null }, carried: won });
    const run2 = await result(december, own, s1, THREE, abs, "2027-12-20");
    expect((await db.courseResult.findFirstOrThrow({ where: { runId: run2 } })).grade).toBe("AB");
    expect((await carriedParts(c.id, june, [sitting(s1)])).get(key)).toMatchObject({ carried: won, sit: ["PR"], last: { runId: run2 } });
    // A correction of December reads what stood before December, and May itself has nothing before it.
    expect((await carriedParts(c.id, december, [sitting(s1)])).get(key)!.last!.runId).toBe(run1);
    expect((await carriedParts(c.id, may, [sitting(s1)])).get(key)).toEqual({ carried: {}, sit: ["TH", "PR"], last: null });
    // What is owed now, with no session named; and once passed, nothing is carried on.
    expect((await carriedParts(c.id, null, [sitting(s1)])).get(key)!.sit).toEqual(["PR"]);
    expect([await failedBefore(c.id, june, [sitting(s1), sitting(s3)]), await failedBefore(c.id, may, [sitting(s1)])]).toEqual([new Set([key]), new Set()]);
    await result(june, own, s1, THREE, got({ IN: 14, PR: 12 }, { TH: 30 }), "2028-06-20");
    expect((await carriedParts(c.id, null, [sitting(s1)])).get(key)).toMatchObject({ carried: {}, sit: ["TH", "PR"] });
    // Another college reading by these ids gets nothing.
    expect(await carriedParts(other.id, null, [sitting(s1)])).toEqual(new Map());
    expect(await failedBefore(other.id, june, [sitting(s1)])).toEqual(new Set());
  });

  it("a paper cancelled for malpractice carries nothing, a decision against one classmate or another paper leaves the rest", async () => {
    const [s1, s2, s3] = c.students as [string, string, string];
    await setPlan(c.c1, THREE);
    const session = await c.session("ZZ Cancelled", { students: [], courses: [] });
    const next = await c.session("ZZ After", { kind: "SUPPLEMENTARY", students: [], courses: [] });
    const paper = async (courseId: string) => (await db.examSchedule.create({ data: { schoolId: c.id, sessionId: session, courseId, courseCode: "ZZ", courseName: "ZZ", at: new Date("2029-05-02T04:30:00Z") }, select: { id: true } })).id;
    const [p1, p2] = [await paper(c.c1), await paper(c.c2)];
    const v = judgeByPlan(THREE, got({ IN: 14, TH: 50, PR: 9 }), scheme(40), GRADES);
    const run = await result(session, c.c1, s1, THREE, got({ IN: 14, TH: 50, PR: 9 }), "2029-05-20", "FAIL");
    for (const s of [s2, s3]) await db.courseResult.create({ data: { schoolId: c.id, runId: run, studentMembershipId: s, courseId: c.c1, creditsTenths: 30, totalMilli: v.totalMilli, maxMilli: v.maxMilli, grade: "F", pointsTenths: 0, status: "FAIL", partsJson: JSON.stringify(v.parts) } });
    const decide = (student: string, scheduleId: string, decision: string) => db.malpractice.create({ data: { schoolId: c.id, sessionId: session, scheduleId, studentMembershipId: student, note: "ZZ", reportedByUserId: c.user.ctrl!, decision, decidedAt: new Date() } });
    await decide(s1, p1, "CANCEL_PAPER");
    await decide(s2, p2, "CANCEL_PAPER");
    await decide(s3, p2, "CANCEL_SESSION");
    const owed = await carriedParts(c.id, next, [s1, s2, s3].map((s) => ({ studentMembershipId: s, courseId: c.c1 })));
    expect([s1, s2, s3].map((s) => owed.get(`${s}|${c.c1}`)!.sit)).toEqual([["TH", "PR"], ["PR"], ["TH", "PR"]]);
  });

  it("the last day is counted from the day on the record and the programme's years, for this college's own students", async () => {
    const [s1, s2] = c.students as [string, string];
    await db.programme.update({ where: { id: c.programmeId }, data: { maxYears: 9 } });
    await db.pupilRecord.upsert({ where: { studentMembershipId: s1 }, create: { schoolId: c.id, studentMembershipId: s1, admissionDate: new Date("2026-08-17T00:00:00Z") }, update: { admissionDate: new Date("2026-08-17T00:00:00Z") } });
    const limits = await paperLimits(c.id, [s1, s2, other.students[0]!]);
    expect(limits).toEqual(new Map([[s1, { maxYears: 9, admittedOn: "2026-08-17", entryYear: 2026 }], [s2, { maxYears: 9, admittedOn: null, entryYear: 2026 }]]));
    expect([s1, s2].map((s) => lastDayOf(new Date("2027-09-20T06:00:00Z"), limits.get(s)))).toEqual(["2035-08-17", "2034-09-20"]);
    expect(await paperLimits(other.id, [s1])).toEqual(new Map());
  });

  it("shut: a class by marks or a finish by courses is refused in a sentence, and a save that asks for neither goes through", async () => {
    expect((plans as unknown as { SHIPPED_OPEN: boolean }).SHIPPED_OPEN).toBe(true);
    const id = await newScheme("ZZ Verdict shut");
    for (const [k, v] of Object.entries(PERCENT)) expect(await refusalOf(saveScheme(admin, input(id, { [k]: v }))), k).toMatchObject({ key: "academics.refuseMarksRulesShut", status: 422 });
    expect(await refusalOf(saveScheme(admin, { ...input(id, PERCENT), id: undefined }))).toMatchObject({ key: "academics.refuseMarksRulesShut" });
    await saveScheme(admin, input(id, { classBy: "AVERAGE", finishBy: "CREDITS" }));
    for (const d of [en, hi, mr]) for (const k of ["refuseMarksRulesShut", "refusePercentBands"]) expect(typeof (d.academics as Record<string, string>)[k]).toBe("string");
  });

  it("open: they are kept by a save that does not name them, and percentages that do not run downward are refused", async () => {
    shut.open = true;
    try {
      const id = await newScheme("ZZ Verdict open");
      await saveScheme(admin, input(id, PERCENT));
      shut.open = false; // an older phone's save, with the switch either way
      await saveScheme(admin, input(id, { totalCredits: 164 }));
      expect(await rulesIn(id)).toMatchObject({ ...PERCENT, totalCredits: 164 });
      shut.open = true;
      expect(await refusalOf(saveScheme(admin, input(id, { percentBands: [] })))).toMatchObject({ key: "academics.refusePercentBands" });
      // The class that does not run downward is named, in a sentence of its own (MRK-14).
      expect(await refusalOf(saveScheme(admin, input(id, { percentBands: [{ cls: "FIRST", minPercent: 40 }, { cls: "PASS", minPercent: 60 }] })))).toMatchObject({ key: "academics.refusePercentOrder", vars: { lower: "Pass class", upper: "First class" } });
      expect(await refusalOf(saveScheme(admin, input(await newScheme("ZZ Verdict none"), { classBy: "PERCENT" })))).toMatchObject({ key: "academics.refusePercentBands" });
    } finally {
      shut.open = false;
    }
  });

  it("once a result is published under the scheme, none of the four can change", async () => {
    shut.open = true;
    try {
      const id = await newScheme("ZZ Verdict published");
      await saveScheme(admin, input(id, PERCENT));
      const courseId = (await db.course.create({ data: { schoolId: c.id, schemeId: id, code: `ZVP${c.suffix}`, name: "ZZ Published", semester: 1, creditsL: 3 }, select: { id: true } })).id;
      await result(await c.session("ZZ Out", { students: [], courses: [] }), courseId, c.students[0]!, PUNE, got({ CE: 20, ESE: 40 }), "2030-05-20");
      for (const over of [{ classBy: "AVERAGE" }, { percentBands: [{ cls: "FIRST", minPercent: 55 }] }, { subjectDistinctionPercent: 80 }, { finishBy: "CREDITS" }]) expect(await refusalOf(saveScheme(admin, input(id, over))), JSON.stringify(over)).toMatchObject({ key: "academics.refuseRulesPublished", status: 409 });
      await saveScheme(admin, input(id, { ...PERCENT, totalCredits: 170 }));
      expect(await rulesIn(id)).toMatchObject({ ...PERCENT, totalCredits: 170 });
    } finally {
      shut.open = false;
    }
  });
});

describe("the correction and grace forms, moved out of the marks page", () => {
  it("send what they sent, and one who may only read sees the grace without its form", async () => {
    vi.stubGlobal("React", React);
    const { CorrectionCard, GraceCard } = await import("@/components/exam-cell/corrections");
    const t = ((k: string) => k) as never;
    const student = { studentMembershipId: "m1", name: "ZZ One" };
    const sheet = { courseId: "k1", published: true, rows: [student] } as never;
    const graces = [{ id: "g1", studentName: "ZZ One", marks: 2, courseCode: "ZZ101", status: "APPROVED", decidedAt: null }] as never;
    const names = (html: string) => [...html.matchAll(/<(?:input|select)[^>]* name="([^"]+)"/g)].map((m) => m[1]).filter((n) => !n!.startsWith("$")).sort();
    const html = (el: React.ReactElement) => renderToStaticMarkup(el);
    expect(names(html(React.createElement(CorrectionCard, { t, sessionId: "s1", sheet, rows: [student] as never, back: "/b" })))).toEqual(["back", "courseId", "marks", "reason", "sessionId", "studentMembershipId"]);
    const grace = (own: typeof sheet | null) => html(React.createElement(GraceCard, { t, locale: "en", zone: "Asia/Kolkata", sessionId: "s1", graces, sheet: own as never, back: "/b" }));
    expect(names(grace(sheet))).toEqual(["back", "courseId", "marks", "reason", "rule", "sessionId", "studentMembershipId"]);
    expect(names(grace(null))).toEqual([]);
    expect(grace(null)).toContain("examCell.graceLine");
  });
});
