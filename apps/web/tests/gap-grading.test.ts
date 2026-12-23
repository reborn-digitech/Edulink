/**
 * EXAM-01, EXAM-04, EXAM-11, the run and its publication: a course with its own table of marks is judged by its parts,
 * with what a student carries from an earlier result; its result keeps the parts beside the sums; a class goes by the
 * percentage of marks where the programme says so. A draft remembers the tables and the earlier results it was worked
 * from, and that is checked while the publication holds the locks. A course without a table is as it was, to the letter.
 * The figures are worked by hand from the ordinances the design read.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/marks-plan", async (original) => ({ ...(await original<typeof import("@/lib/marks-plan")>()), MARKS_PLAN_OPEN: true }));

import { marksPlanSchema, partsGivenBy, partsMax, type GivenBy, type MarksPlan, type PartKind, type Resit, type ResultParts } from "@edulink/contracts";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import { decideGrace, publishRun, runResults } from "@/lib/exam-cell-marks";
import { gradedBy, gradingTableOf, rulesOf } from "@/lib/exam-cell-rules";
import { failedBefore } from "@/lib/marks-carry";
import { classByMarks } from "@/lib/marks-plan";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

type P = [key: string, givenBy: GivenBy, max: number, minPercent: number | null, head?: string | null, kind?: PartKind];
const IN = "COLLEGE" as const;
const EX = "EXAMINATION" as const;
const planOf = (parts: P[], heads: Record<string, number | null>, minPercent: number | null, resit: Resit): MarksPlan =>
  marksPlanSchema.parse({ parts: parts.map(([key, givenBy, max, min, head = null, kind = "WRITTEN"]) => ({ key, name: `ZZ ${key}`, short: key.slice(0, 8), kind, head, givenBy, max, minPercent: min })), heads: Object.entries(heads).map(([key, min]) => ({ key, name: `ZZ ${key}`, minPercent: min })), minPercent, resit });
const PRACTICAL = planOf([["TW", IN, 25, 40, null, "TERM_WORK"], ["PR", EX, 25, 40, null, "PRACTICAL"]], {}, null, "PARTS");
const PUNE = planOf([["CE", IN, 30, 40], ["ESE", EX, 70, 40]], {}, 40, "PARTS");
const VTU = planOf([["CIE", IN, 50, 40], ["SEE", EX, 50, 35]], {}, 40, "PARTS");
const DIPLOMA = planOf([["FATH", IN, 30, null, "T"], ["SATH", EX, 70, null, "T"], ["FAPR", IN, 25, 40, null, "PRACTICAL"], ["SLA", IN, 25, 40, null, "TERM_WORK"]], { T: 40 }, null, "PARTS");
const BPHARM = planOf([["IN", IN, 30, null], ["ESE", EX, 45, null]], {}, 50, "COURSE");
const BDS = planOf([["W", EX, 70, null, "T"], ["V", EX, 20, null, "T", "VIVA"], ["IT", IN, 10, null, "T"], ["PR", EX, 90, null, "P", "PRACTICAL"], ["IP", IN, 10, null, "P"]], { T: 50, P: 50 }, 0, "HEADS");
const md = (resit: Resit) => planOf([["P1", EX, 100, 40, "T"], ["P2", EX, 100, 40, "T"], ["P3", EX, 100, 40, "T"], ["P4", EX, 100, 40, "T"], ["PR", EX, 300, null, "P", "PRACTICAL"], ["VV", EX, 100, null, "P", "VIVA"]], { T: 50, P: 50 }, 0, resit);
const ENGLISH = planOf([["TH", EX, 50, 40]], {}, 40, "COURSE");
const ANATOMY = planOf([["IN", IN, 25, 50], ["TH", EX, 75, 50]], {}, 50, "COURSE");
const THREE = planOf([["IN", IN, 30, 40], ["TH", EX, 70, 40], ["PR", EX, 25, 40, null, "PRACTICAL"]], {}, 40, "PARTS");
const WORK = planOf([["TW", IN, 25, 40, null, "TERM_WORK"]], {}, null, "PARTS");

type Marks = Record<string, number | null>;
type Paper = [courseId: string, kind?: "REGULAR" | "BACKLOG"];

let c: College;
let made = 0;
const RULES = { minPercentPerCourse: 40, atktLimit: 2, totalCredits: 120, internalMax: 30, externalMax: 70, minTermCredits: 0, maxTermCredits: 30 };

const planJson = (plan: MarksPlan | null) => (plan ? JSON.stringify(plan) : null);
async function course(plan: MarksPlan | null, o: { credits?: number; schemeId?: string } = {}): Promise<{ id: string; code: string; plan: MarksPlan | null }> {
  const code = `ZG${(made += 1) + 10}${c.suffix}`;
  const { id } = await db.course.create({ data: { schoolId: c.id, schemeId: o.schemeId ?? c.schemeId, code, name: `ZZ ${code}`, semester: 1, creditsL: o.credits ?? 3, marksPlan: planJson(plan) }, select: { id: true } });
  return { id, code, plan };
}
type Course = Awaited<ReturnType<typeof course>>;
/** One teaching of a course, its college marks locked by the head: by part, or one figure as a lock without a table has it. */
async function teach(k: Course, marks: Record<string, Marks | number>, outOf = k.plan ? partsMax(partsGivenBy(k.plan, "COLLEGE")) : 30, termId = c.term): Promise<void> {
  const { id } = await db.courseOffering.create({ data: { schoolId: c.id, termId, courseId: k.id }, select: { id: true } });
  const totals = Object.entries(marks).map(([studentMembershipId, m]) =>
    typeof m === "number" ? { studentMembershipId, totalHundredths: m * 100 } : { studentMembershipId, totalHundredths: Object.values(m).reduce<number>((a, x) => a + (x ?? 0) * 100, 0), parts: Object.fromEntries(Object.entries(m).map(([p, x]) => [p, (x ?? 0) * 100])) },
  );
  await db.internalLock.create({ data: { schoolId: c.id, offeringId: id, termId, outOf, totalsJson: JSON.stringify(totals), lockedByUserId: c.user.ctrl! } });
}
async function sessionOf(name: string, kind: "REGULAR" | "SUPPLEMENTARY", forms: Record<string, Paper[]>, termId = c.term): Promise<string> {
  const id = await c.session(name, { kind, students: [], termId });
  for (const [student, papers] of Object.entries(forms))
    await db.examForm.create({ data: { schoolId: c.id, sessionId: id, studentMembershipId: student, coursesJson: JSON.stringify(papers.map(([courseId, k = "REGULAR"]) => ({ courseId, kind: k }))), eligibilityJson: "{}", eligible: true, noDues: true, status: "APPROVED", submittedAt: new Date(), lockedAt: new Date() } });
  return id;
}
/** Both entries of each examination part, agreed; null is an absence, and a part named in `open` was typed by one person only. */
async function type(session: string, k: Course, student: string, marks: Marks, open: string[] = []): Promise<void> {
  const partsJson = Object.fromEntries(
    Object.entries(marks).map(([p, m]) => {
      const entry = (byUserId: string) => ({ milli: m === null ? null : m * 1000, absent: m === null, byUserId, at: new Date().toISOString() });
      const agreed = !open.includes(p);
      return [p, { entry1: entry(c.user.ctrl!), entry2: agreed ? entry(c.user.ctrl2!) : null, milli: agreed && m !== null ? m * 1000 : null, absent: agreed && m === null, matched: agreed, graceMilli: 0 }];
    }),
  );
  const all = open.length === 0;
  const got = Object.values(marks).filter((m): m is number => m !== null);
  await db.examMark.create({ data: { schoolId: c.id, sessionId: session, courseId: k.id, studentMembershipId: student, externalMilli: all && got.length ? got.reduce((a, m) => a + m * 1000, 0) : null, absent: all && got.length === 0, matched: all, partsJson: JSON.stringify(partsJson), source: "DOUBLE_ENTRY", version: 1, enteredByUserId: c.user.ctrl! } });
}
const compute = async (session: string, reason?: string) => (await runResults(c.ctx("ctrl"), session, reason)).id!;
const publish = (session: string, run: string, who: "ctrl" | "principal" = "ctrl") => publishRun(c.ctx(who), session, run);
const out = async (session: string) => {
  const run = await compute(session);
  await publish(session, run);
  return run;
};
const laterTerm = async (name: string) => (await db.academicTerm.create({ data: { schoolId: c.id, name: `ZZ ${name} ${c.stamp}`, academicYear: "2027-28", startsOn: "2027-07-01", endsOn: "2027-11-30", registrationOpensOn: "2027-07-01", registrationClosesOn: "2027-07-15" }, select: { id: true } })).id;
const rowOf = (run: string, student: string, courseId: string) => db.courseResult.findFirst({ where: { runId: run, studentMembershipId: student, courseId } });
/** A result as a person reads it: total, maximum, result, grade. */
const read = async (run: string, student: string, courseId: string) => {
  const r = await rowOf(run, student, courseId);
  return r && [r.totalMilli / 1000, r.maxMilli / 1000, r.status === "ATKT" ? "FAIL" : r.status, r.grade];
};
const partsOf = async (run: string, student: string, courseId: string) => JSON.parse((await rowOf(run, student, courseId))!.partsJson!) as ResultParts;
const termOf = (run: string, student: string) => db.termResult.findFirstOrThrow({ where: { runId: run, studentMembershipId: student } });
const stale = { key: "examCell.refuseRunStale", status: 409 };

beforeAll(async () => {
  c = await makeCollege("GapGrading", { students: 6 });
}, 120_000);
afterAll(async () => {
  if (c) await c.drop();
  await db.$disconnect();
}, 120_000);

describe("a course without a table", () => {
  it("is as it was: the same rows from a corrected run, no parts, and a stamp of the schemes alone, so a draft made before still publishes", async () => {
    const [s1, s2] = c.students as [string, string];
    const session = await c.session("ZZ Plain", { students: [s1, s2] });
    await c.mark(session, c.c1, s1, 20_000);
    await c.mark(session, c.c2, s1, 38_500);
    await c.mark(session, c.c1, s2, null);
    await c.mark(session, c.c2, s2, 60_000);
    const run = await compute(session);
    const { passingRules, gradingTable } = await db.scheme.findUniqueOrThrow({ where: { id: c.schemeId } });
    const before = createHash("sha256").update(JSON.stringify([[c.schemeId, gradedBy(rulesOf(passingRules), gradingTableOf(gradingTable))]])).digest("hex").slice(0, 16);
    expect(JSON.parse((await db.resultRun.findUniqueOrThrow({ where: { id: run } })).summaryJson)).toEqual({ students: 2, passed: 0, atkt: 2, failed: 0, gradedBy: before });
    // 20 inside with 20 of 70 is 28.57 % in the paper, a fail; with 38.5 it is 58.5 of 100.
    expect([await read(run, s1, c.c1), await read(run, s1, c.c2), await read(run, s2, c.c1), await read(run, s2, c.c2)]).toEqual([[40, 100, "FAIL", "F"], [58.5, 100, "PASS", "B"], [20, 100, "ABSENT", "AB"], [80, 100, "PASS", "A+"]]);
    await publish(session, run);
    const rows = async (id: string) => (await db.courseResult.findMany({ where: { runId: id }, orderBy: [{ studentMembershipId: "asc" }, { courseId: "asc" }] })).map((r) => ({ ...r, id: "", runId: "" }));
    const again = await compute(session, "ZZ worked again");
    expect(await rows(again)).toEqual(await rows(run));
    expect((await rows(again)).map((r) => r.partsJson)).toEqual([null, null, null, null]);
    expect((await publish(session, again, "principal")).ok).toBe(true);
  });
});

describe("a course judged by its own table", () => {
  it("the same 20 and 20: 40 of 50 by the practical's own table, a pass; the parts are kept beside the sums, which add up to them", async () => {
    const [s1] = c.students as [string];
    const k = await course(PRACTICAL);
    await teach(k, { [s1]: 20 });
    const session = await sessionOf("ZZ Practical", "REGULAR", { [s1]: [[k.id]] });
    await type(session, k, s1, { PR: 20 });
    const run = await out(session);
    expect(await rowOf(run, s1, k.id)).toMatchObject({ internalMilli: 20_000, externalMilli: 20_000, graceMilli: 0, totalMilli: 40_000, maxMilli: 50_000, grade: "A+", status: "PASS" });
    const { parts, met, minPercent } = await partsOf(run, s1, k.id);
    expect(parts.map((p) => [p.key, p.milli, p.maxMilli, p.minPercent, p.met, p.carriedFrom])).toEqual([["TW", 20_000, 25_000, 40, true, null], ["PR", 20_000, 25_000, 40, true, null]]);
    expect([met, minPercent]).toEqual([true, 40]);
  });

  it("Karnataka: 20 and 17.5 make 37.5, a fail, and the paper is sat again whole; 23 and 17 fail on 34 %; then 20 and 20 pass", async () => {
    const [s1, s2] = c.students as [string, string];
    const k = await course(VTU);
    await teach(k, { [s1]: { CIE: 20 }, [s2]: { CIE: 23 } });
    const may = await sessionOf("ZZ VTU May", "REGULAR", { [s1]: [[k.id]], [s2]: [[k.id]] });
    await type(may, k, s1, { SEE: 17.5 });
    await type(may, k, s2, { SEE: 17 });
    const first = await out(may);
    expect([await read(first, s1, k.id), await read(first, s2, k.id)]).toEqual([[37.5, 100, "FAIL", "F"], [40, 100, "FAIL", "F"]]);
    const next = await sessionOf("ZZ VTU December", "SUPPLEMENTARY", { [s1]: [[k.id, "BACKLOG"]] });
    await type(next, k, s1, { SEE: 20 });
    const second = await out(next);
    expect(await read(second, s1, k.id)).toEqual([40, 100, "PASS", "P"]);
    expect((await partsOf(second, s1, k.id)).parts.every((p) => p.carriedFrom === null)).toBe(true);
  });

  it("pharmacy 38 and 37 of 75; dentistry 50 and 49; medicine with a paper of 39; nursing's English at 45 % and an inside of 10 of 25", async () => {
    const [s1, s2] = c.students as [string, string];
    const [bpharm, bds, medicine, english, anatomy] = [await course(BPHARM), await course(BDS), await course(md("COURSE")), await course(ENGLISH), await course(ANATOMY)];
    await teach(bpharm, { [s1]: { IN: 10 }, [s2]: { IN: 10 } });
    await teach(bds, { [s1]: { IT: 7, IP: 7 } });
    await teach(anatomy, { [s1]: { IN: 10 } });
    const session = await sessionOf("ZZ Councils", "REGULAR", { [s1]: [[bpharm.id], [bds.id], [medicine.id], [english.id], [anatomy.id]], [s2]: [[bpharm.id]] });
    await type(session, bpharm, s1, { ESE: 28 });
    await type(session, bpharm, s2, { ESE: 27 });
    await type(session, bds, s1, { W: 33, V: 10, PR: 42 });
    await type(session, medicine, s1, { P1: 39, P2: 60, P3: 60, P4: 60, PR: 200, VV: 60 });
    await type(session, english, s1, { TH: 22.5 });
    await type(session, anatomy, s1, { TH: 60 });
    const run = await out(session);
    expect([await read(run, s1, bpharm.id), await read(run, s2, bpharm.id), await read(run, s1, bds.id), await read(run, s1, medicine.id), await read(run, s1, english.id), await read(run, s1, anatomy.id)]).toEqual([
      [38, 75, "PASS", "C"], // 50.67 %
      [37, 75, "FAIL", "F"],
      [99, 200, "FAIL", "F"],
      [479, 800, "FAIL", "F"],
      [22.5, 50, "PASS", "P"],
      [70, 100, "FAIL", "F"],
    ]);
    expect((await partsOf(run, s1, bds.id)).heads.map((h) => [h.key, h.milli, h.met])).toEqual([["T", 50_000, true], ["P", 49_000, false]]);
    expect((await partsOf(run, s1, medicine.id)).parts.filter((p) => p.met === false).map((p) => p.key)).toEqual(["P1"]);
    expect(await rowOf(run, s1, english.id)).toMatchObject({ internalMilli: null, externalMilli: 22_500 });
  });

  it("college marks only: 18 of 25 passes with no mark row at all, and the exam cell is asked for nothing", async () => {
    const [s1] = c.students as [string];
    const k = await course(WORK);
    await teach(k, { [s1]: { TW: 18 } });
    const session = await sessionOf("ZZ Term work", "REGULAR", { [s1]: [[k.id]] });
    expect(await read(await out(session), s1, k.id)).toEqual([18, 25, "PASS", "A"]);
    expect(await db.examMark.count({ where: { sessionId: session } })).toBe(0);
  });

  it("a part two people have not agreed on stops the run by name, and so does a missing or misfitting college mark", async () => {
    const [s1, s2] = c.students as [string, string];
    const [k, diploma] = [await course(THREE), await course(DIPLOMA)];
    const session = await sessionOf("ZZ Open parts", "REGULAR", { [s1]: [[k.id], [diploma.id]], [s2]: [[k.id]] });
    await type(session, k, s1, { TH: 45, PR: 20 }, ["PR"]);
    expect(await refusalOf(compute(session))).toEqual({ key: "examCell.refusePartsPending", status: 409, vars: { count: 4, parts: `${k.code} (ZZ PR, ZZ TH), ${diploma.code} (ZZ SATH)` } });
    await db.examMark.deleteMany({ where: { sessionId: session } });
    await type(session, k, s1, { TH: 45, PR: 20 });
    await type(session, k, s2, { TH: null, PR: null });
    await type(session, diploma, s1, { SATH: 30 });
    // The one absent from every paper needs no college mark: AB whatever it is. A lock without parts says nothing of three.
    await teach(diploma, { [s1]: 42 });
    expect(await refusalOf(compute(session))).toEqual({ key: "examCell.refuseInternalsMissing", status: 409, vars: { count: 2, courses: `${k.code} (ZZ IN), ${diploma.code} (ZZ FATH, ZZ FAPR, ZZ SLA)` } });
    await teach(diploma, { [s1]: { FATH: 12, FAPR: 20, SLA: 10 } });
    await teach(k, { [s1]: { IN: 14 } }, 40);
    expect(await refusalOf(compute(session))).toMatchObject({ key: "examCell.refuseInternalOutOf", vars: { courses: k.code } });
    await teach(k, { [s1]: { IN: 14 } });
    const run = await compute(session);
    expect([await read(run, s1, k.id), await read(run, s2, k.id), await read(run, s1, diploma.id)]).toEqual([[79, 125, "PASS", "B+"], [0, 125, "ABSENT", "AB"], [72, 150, "PASS", "P"]]);
    for (const d of [en, hi, mr]) expect((d.examCell as Record<string, string>).refusePartsPending).toMatch(/\{parts\}.*\{count\}/);
  });

  it("a course that carries no credit must be passed and does not touch the average", async () => {
    const [s1] = c.students as [string];
    const [k, none] = [await course(PUNE), await course(PUNE, { credits: 0 })];
    await teach(k, { [s1]: { CE: 20 } });
    await teach(none, { [s1]: { CE: 20 } });
    const session = await sessionOf("ZZ No credit", "REGULAR", { [s1]: [[k.id], [none.id]] });
    await type(session, k, s1, { ESE: 50 });
    await type(session, none, s1, { ESE: 10 });
    const run = await compute(session);
    expect(await termOf(run, s1)).toMatchObject({ sgpaHundredths: 800, creditsAttemptedTenths: 30, creditsEarnedTenths: 30, status: "ATKT", cls: null });
    await db.examForm.updateMany({ where: { sessionId: session }, data: { coursesJson: JSON.stringify([{ courseId: k.id, kind: "REGULAR" }]) } });
    expect(await termOf(await compute(session), s1)).toMatchObject({ sgpaHundredths: 800, status: "PASS" });
  });
});

describe("a student who sits again", () => {
  it("the theory of 30 is carried into two sessions, also over an absence and over a figure typed for it; practical 12 then makes 56 of 125", async () => {
    const [s1] = c.students as [string];
    const k = await course(THREE);
    await teach(k, { [s1]: { IN: 14 } });
    const may = await sessionOf("ZZ Carry May", "REGULAR", { [s1]: [[k.id]] });
    await type(may, k, s1, { TH: 30, PR: 9 });
    const first = await out(may);
    expect(await read(first, s1, k.id)).toEqual([53, 125, "FAIL", "F"]);
    const december = await sessionOf("ZZ Carry December", "SUPPLEMENTARY", { [s1]: [[k.id, "BACKLOG"]] });
    await type(december, k, s1, { PR: null });
    const second = await out(december);
    expect(await read(second, s1, k.id)).toEqual([44, 125, "ABSENT", "AB"]);
    const june = await sessionOf("ZZ Carry June", "SUPPLEMENTARY", { [s1]: [[k.id, "BACKLOG"]] });
    await type(june, k, s1, { TH: 70, PR: 12 });
    const third = await out(june);
    expect(await rowOf(third, s1, k.id)).toMatchObject({ internalMilli: 14_000, externalMilli: 42_000, totalMilli: 56_000, status: "PASS", grade: "P" });
    const may1 = (await db.examSession.findUniqueOrThrow({ where: { id: may } })).name;
    expect((await partsOf(third, s1, k.id)).parts.map((p) => [p.key, p.milli, p.carriedFrom])).toEqual([["IN", 14_000, null], ["TH", 30_000, { runId: first, sessionName: may1 }], ["PR", 12_000, null]]);
    expect(await db.backlog.findUniqueOrThrow({ where: { studentMembershipId_courseId: { studentMembershipId: s1, courseId: k.id } } })).toMatchObject({ status: "CLEARED", attempts: 3 });
  });

  it("cancelled for malpractice, the theory of 50 is not carried: both papers are asked for", async () => {
    const [s1] = c.students as [string];
    const k = await course(THREE);
    await teach(k, { [s1]: { IN: 14 } });
    const may = await sessionOf("ZZ Cancelled May", "REGULAR", { [s1]: [[k.id]] });
    await type(may, k, s1, { TH: 50, PR: 9 });
    const paper = await db.examSchedule.create({ data: { schoolId: c.id, sessionId: may, courseId: k.id, courseCode: k.code, courseName: "ZZ", at: new Date() }, select: { id: true } });
    await db.malpractice.create({ data: { schoolId: c.id, sessionId: may, scheduleId: paper.id, studentMembershipId: s1, note: "ZZ", reportedByUserId: c.user.ctrl!, decision: "CANCEL_PAPER", decidedAt: new Date() } });
    await out(may);
    const next = await sessionOf("ZZ Cancelled December", "SUPPLEMENTARY", { [s1]: [[k.id, "BACKLOG"]] });
    await type(next, k, s1, { PR: 12 });
    expect(await refusalOf(compute(next))).toMatchObject({ key: "examCell.refusePartsPending", vars: { count: 1, parts: `${k.code} (ZZ TH)` } });
  });

  it("failed only inside: left out until new college marks are locked, then judged with nothing typed; the old result keeps its own marks", async () => {
    const [s1, s2, s3] = c.students as [string, string, string];
    const [pune, diploma, other] = [await course(PUNE), await course(DIPLOMA), await course(PUNE)];
    await teach(pune, { [s1]: { CE: 11 } });
    await teach(diploma, { [s2]: { FATH: 12, FAPR: 20, SLA: 9 } });
    await teach(other, { [s3]: { CE: 20 } });
    const may = await sessionOf("ZZ Inside May", "REGULAR", { [s1]: [[pune.id]], [s2]: [[diploma.id]], [s3]: [[other.id]] });
    await type(may, pune, s1, { ESE: 60 });
    await type(may, diploma, s2, { SATH: 30 });
    await type(may, other, s3, { ESE: 40 });
    const first = await out(may);
    expect([await read(first, s1, pune.id), await read(first, s2, diploma.id)]).toEqual([[71, 100, "FAIL", "F"], [71, 150, "FAIL", "F"]]);

    const next = await sessionOf("ZZ Inside December", "SUPPLEMENTARY", { [s1]: [[pune.id, "BACKLOG"]], [s2]: [[diploma.id, "BACKLOG"]], [s3]: [[other.id, "BACKLOG"]] });
    await type(next, other, s3, { ESE: 41 });
    const waiting = await compute(next);
    expect([await read(waiting, s1, pune.id), await read(waiting, s2, diploma.id)]).toEqual([null, null]);
    // The year taken again: a term's own course is not left out in silence, the head's new lock is asked for.
    const year = await sessionOf("ZZ Inside year again", "REGULAR", { [s1]: [[pune.id]] }, await laterTerm("Inside"));
    expect(await refusalOf(compute(year))).toMatchObject({ key: "examCell.refuseInternalsMissing", vars: { count: 1, courses: `${pune.code} (ZZ CE)` } });

    await teach(pune, { [s1]: { CE: 12 } });
    await teach(diploma, { [s2]: { FATH: 12, FAPR: 20, SLA: 10 } });
    // May corrected for a classmate meanwhile: these two keep the marks May was made of, and their new ones are still new.
    const corrected = await compute(may, "ZZ a classmate's mark");
    expect([await read(corrected, s1, pune.id), await read(corrected, s2, diploma.id)]).toEqual([[71, 100, "FAIL", "F"], [71, 150, "FAIL", "F"]]);
    await publish(may, corrected, "principal");
    const second = await out(next);
    expect([await read(second, s1, pune.id), await read(second, s2, diploma.id)]).toEqual([[72, 100, "PASS", "A"], [72, 150, "PASS", "P"]]);
    expect(await db.examMark.count({ where: { sessionId: next, studentMembershipId: { in: [s1, s2] } } })).toBe(0);
    expect((await partsOf(second, s1, pune.id)).parts.find((p) => p.key === "ESE")!.carriedFrom).toMatchObject({ runId: corrected });
  });

  it("the university's own figure for the inside, imported for an old paper failed only there, is new marks: judged, with no new lock", async () => {
    const [s1] = c.students as [string];
    const k = await course(PUNE);
    await teach(k, { [s1]: { CE: 11 } });
    const may = await sessionOf("ZZ Imported May", "REGULAR", { [s1]: [[k.id]] });
    await type(may, k, s1, { ESE: 60 });
    await out(may);
    const next = await sessionOf("ZZ Imported December", "SUPPLEMENTARY", { [s1]: [[k.id, "BACKLOG"]] });
    await db.examMark.create({ data: { schoolId: c.id, sessionId: next, courseId: k.id, studentMembershipId: s1, internalMilli: 15_000, matched: true, source: "IMPORT", version: 1, enteredByUserId: c.user.ctrl! } });
    expect(await read(await out(next), s1, k.id)).toEqual([75, 100, "PASS", "A"]);
  });

  it("a year taken again and failed inside again, already judged beside the old papers: the term's own lock is final, so the term's result does not wait for another", async () => {
    const [s1] = c.students as [string];
    const k = await course(PUNE);
    await teach(k, { [s1]: { CE: 11 } });
    const may = await sessionOf("ZZ Again May", "REGULAR", { [s1]: [[k.id]] });
    await type(may, k, s1, { ESE: 60 });
    await out(may);
    const term = await laterTerm("Again");
    await teach(k, { [s1]: { CE: 10 } }, undefined, term);
    const old = await out(await sessionOf("ZZ Again old papers", "SUPPLEMENTARY", { [s1]: [[k.id, "BACKLOG"]] }, term));
    expect(await read(old, s1, k.id)).toEqual([70, 100, "FAIL", "F"]);
    const run = await compute(await sessionOf("ZZ Again term", "REGULAR", { [s1]: [[k.id]] }, term));
    expect(await read(run, s1, k.id)).toEqual([70, 100, "FAIL", "F"]);
  });
});

describe("the class by the percentage of marks", () => {
  it("72 % is a first class at the first attempt, without credits too; none on a supplementary, none where the year is repeated", async () => {
    const [, s2, , s4] = c.students as [string, string, string, string];
    const schemeId = (await db.scheme.create({ data: { schoolId: c.id, programmeId: c.programmeId, name: "ZZ Diploma in pharmacy", effectiveYear: 2026, passingRules: JSON.stringify({ ...RULES, classBy: "PERCENT", percentBands: [{ cls: "FIRST", minPercent: 60 }, { cls: "PASS", minPercent: 40 }], subjectDistinctionPercent: 75 }) }, select: { id: true } })).id;
    await db.studentProgramme.updateMany({ where: { schoolId: c.id, studentMembershipId: { in: [s2, s4] } }, data: { schemeId } });
    const two = planOf([["IN", IN, 100, 40], ["TH", EX, 100, 40]], {}, 40, "PARTS");
    const [a, b] = [await course(two, { schemeId, credits: 0 }), await course(two, { schemeId, credits: 0 })];
    await teach(a, { [s2]: { IN: 70 }, [s4]: { IN: 70 } });
    await teach(b, { [s2]: { IN: 68 }, [s4]: { IN: 68 } });
    const may = await sessionOf("ZZ Class May", "REGULAR", { [s2]: [[a.id], [b.id]], [s4]: [[a.id], [b.id]] });
    for (const [s, second] of [[s2, 70], [s4, 30]] as const) {
      await type(may, a, s, { TH: 80 });
      await type(may, b, s, { TH: second });
    }
    const first = await compute(may);
    // 150 and 138 of 200 are 288 of 400, 72 %. By average it would have had no class at all, as nothing carries credits.
    expect(await termOf(first, s2)).toMatchObject({ status: "PASS", sgpaHundredths: null, cls: "FIRST" });
    expect(await termOf(first, s4)).toMatchObject({ status: "ATKT", cls: null });
    await publish(may, first);
    // The failed subject passed on its own later, and then the whole year taken again at 72 %.
    const december = await sessionOf("ZZ Class December", "SUPPLEMENTARY", { [s4]: [[b.id, "BACKLOG"]] });
    await type(december, b, s4, { TH: 70 });
    const late = await compute(december);
    expect(await termOf(late, s4)).toMatchObject({ status: "PASS", cls: null });
    const year = await sessionOf("ZZ Class year again", "REGULAR", { [s4]: [[a.id], [b.id]] });
    await type(year, a, s4, { TH: 80 });
    await type(year, b, s4, { TH: 70 });
    const again = await compute(year);
    expect(await termOf(again, s4)).toMatchObject({ status: "PASS", cls: null });

    // The two functions speak of the same thing: what one gives, the other reads as it stands.
    const rows = await db.courseResult.findMany({ where: { runId: again } });
    const before = await failedBefore(c.id, year, rows);
    const rules = rulesOf((await db.scheme.findUniqueOrThrow({ where: { id: schemeId } })).passingRules);
    const term = { sessionKind: "REGULAR", status: "PASS" };
    expect(classByMarks(rows, { ...term, failedBefore: before }, rules)).toEqual({ percentMilli: 72_000, cls: null, distinctions: [] });
    expect(classByMarks(rows, { ...term, failedBefore: new Set() }, rules)).toMatchObject({ cls: "FIRST", distinctions: [a.id] });
    const courseIds = new Set<string>([b.id]);
    // @ts-expect-error A set of course ids would find nobody in it and give the class: it is not taken.
    classByMarks(rows, { ...term, failedBefore: courseIds }, rules);
  });

  it("a draft whose class was given before an earlier failure came out is worked out again, for a course without a table too", async () => {
    const [, s2] = c.students as [string, string];
    const schemeId = (await db.studentProgramme.findFirstOrThrow({ where: { studentMembershipId: s2 } })).schemeId;
    const k = await course(null, { schemeId });
    await teach(k, { [s2]: 20 });
    const [early, late] = [await sessionOf("ZZ Early", "REGULAR", { [s2]: [[k.id]] }), await sessionOf("ZZ Late", "REGULAR", { [s2]: [[k.id]] })];
    await c.mark(early, k.id, s2, 10_000);
    await c.mark(late, k.id, s2, 50_000);
    const draft = await compute(late);
    expect((await termOf(draft, s2)).cls).toBe("FIRST");
    await out(early);
    expect(await refusalOf(publish(late, draft))).toMatchObject(stale);
    expect((await termOf(await out(late), s2)).cls).toBeNull();
  });
});

describe("what a draft was worked out from", () => {
  /** A regular session of one student and one course by a table, typed and computed. */
  const drafted = async (name: string, plan: MarksPlan | null, ese = 50) => {
    const [s1] = c.students as [string];
    const k = await course(plan);
    await teach(k, { [s1]: plan ? { CE: 20 } : 20 });
    const session = await sessionOf(name, "REGULAR", { [s1]: [[k.id]] });
    if (plan) await type(session, k, s1, { ESE: ese });
    else await c.mark(session, k.id, s1, ese * 1000);
    return { k, session, run: await compute(session), s1 };
  };
  const setPlan = (id: string, plan: MarksPlan | null) => db.course.update({ where: { id }, data: { marksPlan: planJson(plan) } });
  const statusOf = async (run: string) => (await db.resultRun.findUniqueOrThrow({ where: { id: run } })).status;

  it("a table changed, given or taken away since is refused; put back as it was, the draft publishes", async () => {
    const x = await drafted("ZZ Table changed", PUNE);
    for (const plan of [{ ...PUNE, minPercent: 75 }, null]) {
      await setPlan(x.k.id, plan);
      expect(await refusalOf(publish(x.session, x.run))).toMatchObject(stale);
    }
    await setPlan(x.k.id, PUNE);
    expect((await publish(x.session, x.run)).ok).toBe(true);
    const y = await drafted("ZZ Table given", null);
    await setPlan(y.k.id, PUNE);
    expect(await refusalOf(publish(y.session, y.run))).toMatchObject(stale);
    // A draft from before runs kept a stamp was made without tables, and says nothing of one given since.
    await db.resultRun.update({ where: { id: y.run }, data: { summaryJson: "{}" } });
    expect(await refusalOf(publish(y.session, y.run))).toMatchObject(stale);
    await setPlan(y.k.id, null);
    expect((await publish(y.session, y.run)).ok).toBe(true);
  });

  it("an earlier result corrected since the mark was carried from it is refused, and the new run carries the corrected one", async () => {
    const [s1] = c.students as [string];
    const k = await course(THREE);
    await teach(k, { [s1]: { IN: 14 } });
    const may = await sessionOf("ZZ Corrected May", "REGULAR", { [s1]: [[k.id]] });
    await type(may, k, s1, { TH: 30, PR: 9 });
    await out(may);
    const next = await sessionOf("ZZ Corrected December", "SUPPLEMENTARY", { [s1]: [[k.id, "BACKLOG"]] });
    await type(next, k, s1, { PR: 12 });
    const draft = await compute(next);
    const old = await db.examMark.findFirstOrThrow({ where: { sessionId: may, studentMembershipId: s1 } });
    const parts = JSON.parse(old.partsJson!) as Record<string, { milli: number }>;
    parts.TH!.milli = 35_000;
    await db.examMark.create({ data: { schoolId: c.id, sessionId: may, courseId: k.id, studentMembershipId: s1, externalMilli: 44_000, absent: false, matched: true, partsJson: JSON.stringify(parts), source: "REVALUATION", reason: "ZZ", version: 2, enteredByUserId: c.user.ctrl! } });
    const corrected = await compute(may, "ZZ revalued");
    await publish(may, corrected, "principal");
    expect(await refusalOf(publish(next, draft))).toMatchObject(stale);
    const run = await out(next);
    expect(await read(run, s1, k.id)).toEqual([61, 125, "PASS", "P"]);
    expect((await partsOf(run, s1, k.id)).parts[1]!.carriedFrom!.runId).toBe(corrected);
  });

  /** Publishes while another hand holds the row and changes something in the same transaction. */
  const against = async (table: "ExamSession" | "Course", id: string, change: (tx: Omit<typeof db, "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends">) => Promise<unknown>, press: () => Promise<unknown>) => {
    let pressed: Promise<unknown> = Promise.resolve();
    await db.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(`SELECT "id" FROM "${table}" WHERE "id" = $1 FOR UPDATE`, id);
      pressed = press().then(() => "published", (e: { key?: string }) => e.key ?? String(e));
      await new Promise((r) => setTimeout(r, 1500));
      await change(tx);
    }, { timeout: 15_000 });
    return pressed;
  };

  it("a scheme's figure or a course's table saved at the very moment of publishing is seen: the publication waits, then refuses", async () => {
    const x = await drafted("ZZ At once", PUNE);
    const kept = (await db.scheme.findUniqueOrThrow({ where: { id: c.schemeId } })).passingRules;
    try {
      expect(await against("ExamSession", x.session, (tx) => tx.scheme.update({ where: { id: c.schemeId }, data: { passingRules: JSON.stringify({ ...RULES, atktLimit: 0 }) } }), () => publish(x.session, x.run))).toBe(stale.key);
    } finally {
      await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: kept } });
    }
    expect(await against("Course", x.k.id, (tx) => tx.course.update({ where: { id: x.k.id }, data: { marksPlan: planJson({ ...PUNE, minPercent: 75 }) } }), () => publish(x.session, x.run))).toBe(stale.key);
    expect(await statusOf(x.run)).toBe("DRAFT");
    await setPlan(x.k.id, PUNE);
    expect((await publish(x.session, x.run)).ok).toBe(true);
  });

  it("a paper left out of the result is no part of what it was worked from: the draft publishes", async () => {
    const [s1] = c.students as [string];
    const schemeId = (await db.scheme.create({ data: { schoolId: c.id, programmeId: c.programmeId, name: "ZZ Old scheme", effectiveYear: 2020, passingRules: JSON.stringify(RULES) }, select: { id: true } })).id;
    const [old, k] = [await course(null, { schemeId }), await course(null)];
    await teach(old, { [s1]: 20 });
    await teach(k, { [s1]: 20 });
    const may = await sessionOf("ZZ Old scheme passed", "REGULAR", { [s1]: [[old.id]] });
    await c.mark(may, old.id, s1, 50_000);
    await out(may);
    const next = await sessionOf("ZZ Old scheme again", "SUPPLEMENTARY", { [s1]: [[old.id, "BACKLOG"], [k.id, "BACKLOG"]] });
    await c.mark(next, old.id, s1, null);
    await c.mark(next, k.id, s1, 50_000);
    const run = await compute(next);
    expect(await read(run, s1, old.id)).toBeNull();
    expect((await publish(next, run)).ok).toBe(true);
  });
});

describe("grace to one part", () => {
  it("the student is told which part the marks went to; without a table the notice names the course alone, as before", async () => {
    const s5 = c.students[4]!;
    const [k, plain] = [await course(PUNE), await course(null)];
    await teach(k, { [s5]: { CE: 20 } });
    await teach(plain, { [s5]: 20 });
    const session = await sessionOf("ZZ Grace", "REGULAR", { [s5]: [[k.id], [plain.id]] });
    for (const x of [k, plain]) {
      await c.mark(session, x.id, s5, 26_000);
      const g = await db.examGrace.create({ data: { schoolId: c.id, sessionId: session, courseId: x.id, studentMembershipId: s5, graceMilli: 2000, rule: "TO_PASS", reason: "ZZ", proposedByUserId: c.user.ctrl!, partKey: x.plan ? "ESE" : null }, select: { id: true } });
      await decideGrace(c.ctx("principal"), g.id, { approve: true });
    }
    const told = await db.notification.findMany({ where: { userId: c.user.s5!, titleKey: "riskDecisions.notifGraceStudent" }, orderBy: { createdAt: "asc" } });
    expect(told.map((n) => (JSON.parse(n.titleVars) as { course: string }).course)).toEqual([`${k.code} (ZZ ESE)`, plain.code]);
  });
});
