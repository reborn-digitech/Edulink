/**
 * EXAM-02: the numbers of an examination scheme are the college's own. A pass mark for each part or none, the class
 * limits, the grace limits and any grade letter are typed on the scheme form, kept with the scheme and read by the run;
 * a scheme that carries none of them gives what it gave before; a published result keeps the numbers it went out by.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActiveContext } from "@/lib/session";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<object>()), requireApiUser: async () => who.ctx }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined }));

import { courseSaveSchema, schemeSaveSchema, academicsStructureSchema } from "@edulink/contracts";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import { saveSchemeAction } from "@/app/(app)/admin/academics/actions";
import { FORM_IDLE } from "@/lib/form-state";
import { academicsStructure, readGradingTable, saveCourse, saveScheme } from "@/lib/academics";
import { proposeGrace, publishRun, runResults } from "@/lib/exam-cell-marks";
import { classFor, courseOutcome, gradingTableOf, rulesOf } from "@/lib/exam-cell-rules";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

let c: College;
let admin: ActiveContext;

beforeAll(async () => {
  c = await makeCollege("GapExams");
  const id = (await db.membership.create({ data: { userId: c.user.ctrl2!, schoolId: c.id, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  admin = { ...c.ctx("ctrl2", "ADMIN"), membershipId: id };
  who.ctx = admin;
  // The internals of the pharmacy example: 15 of 40 for the first student, 14 for the second, 30 for the third.
  const totalsJson = JSON.stringify(c.students.map((studentMembershipId, i) => ({ studentMembershipId, totalHundredths: [1500, 1400, 3000][i]! })));
  await db.internalLock.updateMany({ where: { schoolId: c.id }, data: { outOf: 40, totalsJson } });
}, 120_000);

afterAll(async () => {
  if (c) await c.drop();
  await db.$disconnect();
});

const PHARMACY = "O 10 90\nA 9 80\nB 8 70\nC 7 60\nD 6 50\nF 0 0";

/** The scheme form as the office sends it: the refusal it is answered with, or null once saved. */
async function post(over: Record<string, string>, drop: string[] = []): Promise<string | null> {
  const form = new FormData();
  const all: Record<string, string> = {
    id: c.schemeId, programmeId: c.programmeId, name: "ZZ BPharm 2026", effectiveYear: "2026", gradingTable: PHARMACY,
    minPercentPerCourse: "50", minInternalPercent: "", minExternalPercent: "", atktLimit: "2", totalCredits: "160", internalMax: "40", externalMax: "60", minTermCredits: "0", maxTermCredits: "30",
    graceMaxPerCourse: "5", graceMaxPerSession: "10", classDISTINCTION: "7.50", classFIRST: "6.00", classHIGHER_SECOND: "", classSECOND: "5.00", classPASS: "", ...over,
  };
  for (const [k, v] of Object.entries(all)) if (!drop.includes(k)) form.set(k, v);
  const answer = await saveSchemeAction(FORM_IDLE, form);
  return answer.ok ? null : answer.message!;
}
const saved = () => db.scheme.findUniqueOrThrow({ where: { id: c.schemeId }, select: { passingRules: true, gradingTable: true } });
const input = (rules: Record<string, unknown>) => schemeSaveSchema.parse({ id: c.schemeId, programmeId: c.programmeId, name: "ZZ BPharm 2026", effectiveYear: 2026, gradingTable: [{ grade: "A", points: 10, minPercent: 50 }, { grade: "F", points: 0, minPercent: 0 }], passingRules: { minPercentPerCourse: 50, atktLimit: 2, totalCredits: 160, internalMax: 40, externalMax: 60, minTermCredits: 0, maxTermCredits: 30, ...rules } });
async function results(run: string) {
  const [courses, terms] = await Promise.all([db.courseResult.findMany({ where: { runId: run } }), db.termResult.findMany({ where: { runId: run } })]);
  return c.students.map((s) => ({ courses: courses.filter((r) => r.studentMembershipId === s), term: terms.find((r) => r.studentMembershipId === s)! }));
}

describe("EXAM-02: the scheme's own numbers", () => {
  it("pharmacy: 15 of 40 and 45 of 60 is 60 in all, a pass where the rule asks 50 of the total only", async () => {
    // Letters the platform always had, so that this case holds the pass marks alone.
    await post({ gradingTable: "O 10 90\nA 9 80\nB 8 70\nC 7 60\nP 6 50\nF 0 0" });
    const session = await c.session("ZZ Pharmacy");
    for (const course of [c.c1, c.c2]) for (const [i, s] of c.students.entries()) await c.mark(session, course, s, [45_000, 38_000, 15_000][i]!);
    const [first] = await results((await runResults(c.ctx("ctrl"), session)).id!);
    expect(first!.courses.map((r) => `${r.totalMilli / 1000} ${r.status}`).join(", ")).toBe("60 PASS, 60 PASS");
  });

  it("pharmacy: the grade D is taken, and the classes start at 7.50, 6.00 and 5.00", async () => {
    expect(await post({})).toBeNull();
    const session = await c.session("ZZ Pharmacy D");
    for (const course of [c.c1, c.c2]) for (const [i, s] of c.students.entries()) await c.mark(session, course, s, [45_000, 38_000, 15_000][i]!);
    const [first, second, third] = await results((await runResults(c.ctx("ctrl"), session)).id!);
    expect(first!.courses[0]).toMatchObject({ grade: "C", pointsTenths: 70, status: "PASS" });
    // 14 + 38 is 52: grade D, six points, and an average of 6.00 is the first class here (the second by the old limits).
    expect(second!.courses[0]).toMatchObject({ grade: "D", pointsTenths: 60, status: "PASS" });
    expect(second!.term).toMatchObject({ sgpaHundredths: 600, cls: "FIRST" });
    // 45 in all is under the 50 of the total: still a fail.
    expect(third!.courses[0]!.grade).toBe("F");
    expect(third!.term.status).not.toBe("PASS");
    const rules = rulesOf((await saved()).passingRules);
    expect([750, 749, 600, 599, 500, 499].map((n) => classFor(n, rules.classBands))).toEqual(["DISTINCTION", "FIRST", "FIRST", "SECOND", "SECOND", null]);
  });

  it("medicine: 50 in all with 40 in each part", async () => {
    await post({ minInternalPercent: "40", minExternalPercent: "40" });
    const s = await saved();
    const passes = (internal: number, external: number) => courseOutcome({ internalMilli: internal * 1000, externalMilli: external * 1000, absent: false, graceMilli: 0 }, rulesOf(s.passingRules), gradingTableOf(s.gradingTable)).passed;
    expect(passes(16, 34)).toBe(true); // 40 % inside, 56 % outside, 50 in all
    expect(passes(15, 45)).toBe(false); // the inside part is under 40 %
    expect(passes(30, 23)).toBe(false); // the outside part is under 40 %
    expect(passes(17, 32)).toBe(false); // 49 in all
  });

  it("the grace limits the college typed are the ones a proposal is held to", async () => {
    await post({ graceMaxPerCourse: "2", graceMaxPerSession: "3" });
    const session = await c.session("ZZ Grace");
    for (const course of [c.c1, c.c2]) await c.mark(session, course, c.students[2]!, 18_000); // 30 + 18 is 48 of the 50 asked
    const ask = (courseId: string, marks: number) => proposeGrace(c.ctx("ctrl"), session, { courseId, studentMembershipId: c.students[2]!, marks, rule: "TO_PASS", reason: "ZZ ordinance" });
    expect(await refusalOf(ask(c.c1, 3))).toMatchObject({ key: "examCell.refuseGraceCap", vars: { max: 2 } });
    expect((await ask(c.c1, 2)).ok).toBe(true);
    expect(await refusalOf(ask(c.c2, 2))).toMatchObject({ key: "examCell.refuseGraceCap", vars: { max: 3 } });
  });

  it("the lowest grade's own letter is the one a failed course carries", async () => {
    await post({ gradingTable: "S 10 80\nE 7 50\nRA 0 0" });
    const session = await c.session("ZZ Fail letter");
    for (const course of [c.c1, c.c2]) for (const s of c.students) await c.mark(session, course, s, 15_000);
    const [, , third] = await results((await runResults(c.ctx("ctrl"), session)).id!);
    expect(third!.courses.map((r) => r.grade)).toEqual(["RA", "RA"]);
  });

  it("a grade AB that is worth points (AA, AB, BB ...) is a grade like the others; at nought points it stays the absent mark", () => {
    const marks = { internalMilli: 35_000, externalMilli: 50_000, absent: false, graceMilli: 0 };
    const grade = (rows: [string, number, number][]) => courseOutcome(marks, rulesOf(null), gradingTableOf(JSON.stringify(rows.map(([g, points, minPercent]) => ({ grade: g, points, minPercent })))));
    expect(grade([["AA", 10, 90], ["AB", 9, 80], ["BB", 8, 70], ["FF", 0, 0]])).toMatchObject({ grade: "AB", pointsTenths: 90, passed: true });
    expect(gradingTableOf(JSON.stringify([{ grade: "O", points: 10, minPercent: 50 }, { grade: "F", points: 0, minPercent: 1 }, { grade: "AB", points: 0, minPercent: 0 }])).map((g) => g.grade)).toEqual(["O", "F"]);
  });

  it("classes out of order, or none at all, are refused in a sentence", async () => {
    for (const over of [{ classFIRST: "8.00" }, { classDISTINCTION: "", classFIRST: "", classSECOND: "" }] as Record<string, string>[]) expect(await post(over)).toBe(en.academics.refuseClassBands);
    for (const d of [en, hi, mr]) expect(typeof (d.academics as Record<string, string>).refuseClassBands).toBe("string");
  });
});

describe("EXAM-02: what stands today stays", () => {
  const OLD = { minPercentPerCourse: 40, atktLimit: 4, totalCredits: 120, internalMax: 40, externalMax: 60, minTermCredits: 16, maxTermCredits: 26 };

  it("a scheme saved before these numbers reads as before: one pass mark everywhere, 5 and 10 marks of grace, the old classes", () => {
    expect(rulesOf(JSON.stringify(OLD))).toEqual({
      internalMax: 40, externalMax: 60, minInternalPercent: 40, minExternalPercent: 40, minTotalPercent: 40, atktLimit: 4, graceMaxPerCourse: 5, graceMaxPerSession: 10,
      classBands: [{ cls: "DISTINCTION", minSgpa: 7.75 }, { cls: "FIRST", minSgpa: 6.75 }, { cls: "HIGHER_SECOND", minSgpa: 6.25 }, { cls: "SECOND", minSgpa: 5.5 }, { cls: "PASS", minSgpa: 4 }],
    });
  });

  it("a caller that does not know the new numbers neither sends them nor wipes them", async () => {
    await post({ graceMaxPerCourse: "2", graceMaxPerSession: "3" });
    await saveScheme(admin, input({ totalCredits: 164 }));
    const rules = JSON.parse((await saved()).passingRules) as Record<string, unknown>;
    expect(rules).toMatchObject({ totalCredits: 164, minInternalPercent: 0, minExternalPercent: 0, graceMaxPerCourse: 2, graceMaxPerSession: 3 });
    expect(rules.classBands).toHaveLength(3);
    // A scheme that never had them, saved the same way, still carries none.
    await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: JSON.stringify({ ...OLD }) } });
    await saveScheme(admin, input({}));
    expect(Object.keys(JSON.parse((await saved()).passingRules) as object)).not.toContain("classBands");
  });

  it("the form starts from today's numbers, and from a saved scheme's own", async () => {
    vi.stubGlobal("React", React); // the suite compiles JSX to React.createElement
    const { SchemeRuleFields } = await import("@/components/academics/scheme-rule-fields");
    const t = ((k: string) => k) as never;
    const html = (rules: string) => renderToStaticMarkup(React.createElement(React.Fragment, null, SchemeRuleFields({ t, rules: rulesOf(rules) })));
    const value = (h: string, name: string) => /value="([^"]*)"/.exec((h.match(/<input[^>]*>/g) ?? []).find((x) => x.includes(`name="${name}"`)) ?? "")?.[1];
    const fresh = html(JSON.stringify(OLD));
    expect(["minInternalPercent", "minExternalPercent", "graceMaxPerCourse", "graceMaxPerSession", "classDISTINCTION", "classFIRST", "classHIGHER_SECOND", "classSECOND", "classPASS"].map((n) => value(fresh, n))).toEqual(["40", "40", "5", "10", "7.75", "6.75", "6.25", "5.5", "4"]);
    await post({});
    const own = html((await saved()).passingRules);
    expect(["minInternalPercent", "classDISTINCTION", "classHIGHER_SECOND"].map((n) => value(own, n) ?? "")).toEqual(["", "7.5", ""]);
  });

  it("the college's structure gives a new letter apart, so that a phone built before it still reads the answer", async () => {
    await post({});
    const { structureForPhones } = await import("@/lib/academics");
    const answer = academicsStructureSchema.parse(structureForPhones(await academicsStructure(admin)));
    const scheme = answer.schemes.find((s) => s.id === c.schemeId)!;
    expect(scheme.gradingTable.map((g) => g.grade)).toEqual(["O", "A", "B", "C", "F"]);
    expect(scheme.grades?.map((g) => g.grade)).toEqual(["O", "A", "B", "C", "D", "F"]);
    expect(readGradingTable((await saved()).gradingTable)).toHaveLength(6);
  });

  it("a run computed before the scheme's figures were corrected is not published: it is computed again first", async () => {
    await post({ minPercentPerCourse: "40", minInternalPercent: "40", minExternalPercent: "40" });
    const session = await c.session("ZZ Corrected scheme");
    for (const course of [c.c1, c.c2]) for (const s of c.students) await c.mark(session, course, s, 45_000);
    const run = (await runResults(c.ctx("ctrl"), session)).id!;
    // The first student has 15 of 40 inside: failed by these figures, passed once the office takes the part's mark away.
    expect((await results(run))[0]!.courses.map((r) => r.status)).toEqual(["ATKT", "ATKT"]);
    await post({});
    expect(await refusalOf(publishRun(c.ctx("ctrl"), session, run))).toMatchObject({ key: "examCell.refuseRunStale", status: 409 });
    expect((await results((await runResults(c.ctx("ctrl"), session)).id!))[0]!.courses.map((r) => r.status)).toEqual(["PASS", "PASS"]);
  });

  it("once a result is published under the scheme its marks, grades and classes stay; credits and grace may still change", async () => {
    await post({});
    const session = await c.session("ZZ Published");
    for (const course of [c.c1, c.c2]) for (const [i, s] of c.students.entries()) await c.mark(session, course, s, [45_000, 38_000, 25_000][i]!);
    const run = (await runResults(c.ctx("ctrl"), session)).id!;
    await post({ totalCredits: "164" }); // credits grade nothing: the run still stands
    await publishRun(c.ctx("ctrl"), session, run);
    const before = await results(run);
    for (const over of [{ minPercentPerCourse: "60" }, { minInternalPercent: "40" }, { classFIRST: "6.50" }, { gradingTable: "O 10 80\nD 6 50\nF 0 0" }, { atktLimit: "0" }] as Record<string, string>[]) expect(await post(over), JSON.stringify(over)).toBe(en.academics.refuseRulesPublished);
    expect(await post({ totalCredits: "170", graceMaxPerCourse: "3" })).toBeNull();
    expect(rulesOf((await saved()).passingRules)).toMatchObject({ minInternalPercent: 0, graceMaxPerCourse: 3 });
    // Nor does one of its courses go to another scheme, by whose pass marks a corrected run would judge it.
    const stricter = (await db.scheme.create({ data: { schoolId: c.id, programmeId: c.programmeId, name: "ZZ Stricter", effectiveYear: 2027, gradingTable: "[]", passingRules: "{}" }, select: { id: true } })).id;
    const k = await db.course.findUniqueOrThrow({ where: { id: c.c1 } });
    const save = (schemeId: string) => saveCourse(admin, courseSaveSchema.parse({ id: k.id, schemeId, code: k.code, name: k.name, semester: k.semester, creditsL: k.creditsL, creditsT: k.creditsT, creditsP: k.creditsP, kind: k.kind, outcomes: [] }));
    expect(await refusalOf(save(stricter))).toMatchObject({ key: "academics.refusePlanPublished", status: 409 });
    await save(c.schemeId);
    expect(await results(run)).toEqual(before);
  });
});
