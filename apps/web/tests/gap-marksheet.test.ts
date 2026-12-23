/**
 * EXAM-01, the exam cell's mark sheet part by part: a course with its own table of marks is typed, imported, shown and
 * counted by examination part; a mark carried from an earlier session is shown with that session and is never typed
 * again. A course without a table keeps the sheet, the entry and the import it had.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast: () => undefined }) }));

import { examMarksEntrySchema, examMarksSheetSchema, examSessionViewSchema, marksPlanSchema, type GivenBy, type MarksPlan } from "@edulink/contracts";
import { en } from "@edulink/i18n/en";
import { enterMarksAction } from "@/app/(app)/exam-cell/actions";
import MarksPage from "@/app/(app)/exam-cell/sessions/[sessionId]/marks/page";
import { PartSheet } from "@/components/exam-cell/part-sheet";
import { sessionView } from "@/lib/exam-cell";
import { enterMarks, importMarks, importReport, marksSheet } from "@/lib/exam-cell-marks";
import { gradingTableOf, parseResultFile, rulesOf } from "@/lib/exam-cell-rules";
import { translator } from "@/lib/i18n/dictionary";
import { createSession } from "@/lib/session";
import { partsCounted, rowOf, typePart } from "@/lib/marks-entry";
import { judgeByPlan, readPartMarks } from "@/lib/marks-plan";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { db, makeCollege, refusalOf, type College, type Who } from "./ta-college-exam-cell-fixture";

type P = [key: string, givenBy: GivenBy, max: number, name: string];
const IN = "COLLEGE" as const;
const EX = "EXAMINATION" as const;
const planOf = (parts: P[]): MarksPlan => marksPlanSchema.parse({ parts: parts.map(([key, givenBy, max, name]) => ({ key, name, short: key, kind: "WRITTEN", head: null, givenBy, max, minPercent: 40 })), heads: [], minPercent: 40, resit: "PARTS" });
const THREE = planOf([["IN", IN, 30, "ZZ Tests"], ["TH", EX, 70, "ZZ Theory"], ["PR", EX, 25, "ZZ Practical"]]);
const PRACTICAL = planOf([["TW", IN, 25, "ZZ Term work"], ["PR", EX, 25, "ZZ Practical"]]);
const TERM_WORK = planOf([["TW", IN, 25, "ZZ Term work"]]);
const DIPLOMA = planOf([["FA", IN, 30, "ZZ Class test"], ["SLA", IN, 25, "ZZ Self-learning"], ["SA", EX, 70, "ZZ Theory"]]);
const BOTH = "ZZ Theory, ZZ Practical";
const t = translator("en");

vi.stubGlobal("React", React);

let c: College;
let other: College;
let again: string;
/** Courses with a table of their own: three parts, a practical of 25 and 25, term work alone, and one with two college parts. */
const course: Record<"three" | "practical" | "termWork" | "diploma", string> = { three: "", practical: "", termWork: "", diploma: "" };
const codes: Record<string, string> = {};

beforeAll(async () => {
  [c, other] = await Promise.all([makeCollege("GapMarksheet", { students: 4 }), makeCollege("GapMarksheetB")]);
  for (const [key, plan] of [["three", THREE], ["practical", PRACTICAL], ["termWork", TERM_WORK], ["diploma", DIPLOMA]] as const) {
    codes[key] = `ZM${key.slice(0, 2).toUpperCase()}${c.suffix}`;
    course[key] = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: codes[key]!, name: `ZZ ${key}`, semester: 1, creditsL: 3, marksPlan: JSON.stringify(plan) }, select: { id: true } })).id;
  }
  // The fourth sits again and carries a mark, so the other three are the class of every other session.
  again = c.students.pop()!;
  await db.membership.create({ data: { userId: c.user.principal!, schoolId: c.id, role: "FACULTY", status: "ACTIVE" } });
}, 120_000);
afterAll(async () => {
  __resetCookies();
  for (const x of [c, other]) if (x) await x.drop();
  await db.$disconnect();
}, 120_000);

const sat = (name: string, ids: string[], opts: { students?: string[]; kind?: "SUPPLEMENTARY" } = {}) => c.session(name, { students: c.students, ...opts, courses: ids.map((courseId) => ({ courseId, kind: opts.kind ? ("BACKLOG" as const) : ("REGULAR" as const) })) });
type Typed = [student: string, partKey: string | null, marks: number | "AB"];
const type = (who: Who, session: string, courseId: string, ...marks: Typed[]) =>
  enterMarks(c.ctx(who), session, { courseId, entries: marks.map(([studentMembershipId, partKey, m]) => ({ studentMembershipId, ...(partKey ? { partKey } : {}), marks: m === "AB" ? null : m, absent: m === "AB" })) });
const row = async (session: string, courseId: string, student: string, who: Who = "ctrl") => {
  const sheet = examMarksSheetSchema.parse(await marksSheet(c.ctx(who), session, courseId));
  return { ...sheet.rows.find((r) => r.studentMembershipId === student)!, sheet };
};
const part = (r: Awaited<ReturnType<typeof row>>, key: string) => r.parts!.find((p) => p.key === key)!;
const stored = (session: string, courseId: string, student: string) => db.examMark.findMany({ where: { sessionId: session, courseId, studentMembershipId: student }, orderBy: { version: "asc" } });
const progress = async (session: string, courseId: string) => examSessionViewSchema.parse(await sessionView(c.ctx("ctrl"), session)).marks.find((m) => m.courseId === courseId)!;

/** A published result of one student in the three-part course, so that a later session carries what was passed. */
async function published(session: string, student: string, marks: Record<string, number>) {
  const v = judgeByPlan(THREE, Object.fromEntries(Object.entries(marks).map(([k, m]) => [k, { milli: m * 1000, absent: false, graceMilli: 0, carriedFrom: null }])), rulesOf(JSON.stringify({ minPercentPerCourse: 40, internalMax: 30, externalMax: 70 })), gradingTableOf(null));
  await db.resultRun.create({ data: { schoolId: c.id, sessionId: session, number: 1, status: "PUBLISHED", computedAt: new Date("2026-05-20T05:00:00Z"), computedByUserId: c.user.ctrl!, publishedAt: new Date("2026-05-20T06:00:00Z"), courses: { create: { schoolId: c.id, studentMembershipId: student, courseId: course.three, creditsTenths: 30, totalMilli: v.totalMilli, maxMilli: v.maxMilli, grade: v.grade, pointsTenths: v.pointsTenths, status: "FAIL", partsJson: JSON.stringify(v.parts) } } } });
}

describe("the rules of one part, by hand", () => {
  const at = new Date("2026-12-24T05:00:00Z");
  const e = (milli: number | null) => ({ milli, absent: milli === null });
  it("one person's second typing corrects their first; another person's makes the mark stand or differ; a third is turned away", () => {
    const first = typePart(undefined, e(45_000), "a", at)!;
    expect(first).toMatchObject({ entry1: { milli: 45_000, byUserId: "a" }, entry2: null, matched: false, milli: null });
    const again = typePart(first, e(46_000), "a", at)!;
    expect(again).toMatchObject({ entry1: { milli: 46_000 }, entry2: null, matched: false });
    expect(typePart(again, e(46_000), "b", at)).toMatchObject({ matched: true, milli: 46_000, absent: false });
    const differ = typePart(again, e(null), "b", at)!;
    expect(differ).toMatchObject({ matched: false, milli: null, absent: false });
    expect(typePart(differ, e(46_000), "c", at)).toBeNull();
    expect(partsCounted({ TH: differ, PR: first }, ["TH", "PR"])).toEqual({ matched: 0, mismatched: 1 });
  });
  it("the row stands with its sum only when every part sat now does; absent in one is not absent, absent in all is", () => {
    const of = (milli: number | null, matched = true) => ({ entry1: null, entry2: null, milli, absent: matched && milli === null, matched, graceMilli: 0 });
    expect(rowOf({ TH: of(45_000), PR: of(20_000) }, ["TH", "PR"])).toEqual({ matched: true, externalMilli: 65_000, absent: false });
    expect(rowOf({ TH: of(45_000), PR: of(null, false) }, ["TH", "PR"])).toEqual({ matched: false, externalMilli: null, absent: false });
    expect(rowOf({ TH: of(45_000) }, ["TH", "PR"]).matched).toBe(false);
    expect(rowOf({ TH: of(45_000), PR: of(null) }, ["TH", "PR"])).toEqual({ matched: true, externalMilli: 45_000, absent: false });
    expect(rowOf({ TH: of(null), PR: of(null) }, ["TH", "PR"])).toEqual({ matched: true, externalMilli: null, absent: true });
  });
  it("the file: PART and MARKS beside or instead of INTERNAL and EXTERNAL; a line without a part, and a file without the columns, read as before", () => {
    expect(parseResultFile("PRN,COURSE_CODE,PART,MARKS\nP1,C1,TH,45.5\nP1,C1,PR,ab\nP1,C1,VV,x\nP1,C1,,40").rows.map((r) => r.part)).toEqual([{ name: "TH", marks: 45.5, absent: false }, { name: "PR", marks: null, absent: true }, { name: "VV", marks: null, absent: false }]);
    expect(parseResultFile("PRN,COURSE_CODE,PART,MARKS\nP1,C1,,40").bad).toEqual([{ line: 2, key: "P1/C1", reason: "marks" }]);
    expect(parseResultFile("PRN,COURSE_CODE,INTERNAL,EXTERNAL,PART,MARKS\nP1,C2,20,50,,").rows).toEqual([{ line: 2, prn: "P1", seatNo: "", courseCode: "C2", internal: 20, external: 50, absent: false }]);
    expect(parseResultFile("PRN,COURSE_CODE,PART\nP1,C1,TH").bad[0]).toMatchObject({ line: 1, reason: "columns" });
    expect(parseResultFile("PRN,COURSE_CODE,EXTERNAL,PART\nP1,C2,50,TH").rows[0]).toEqual({ line: 2, prn: "P1", seatNo: "", courseCode: "C2", internal: null, external: 50, absent: false });
  });
});

describe("typing by part", () => {
  it("a table the office changes at that very moment: marks typed, or read from a file, for the old one are not stored", async () => {
    const [s1] = c.students as [string];
    const code = `ZMRC${c.suffix}`;
    const id = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code, name: "ZZ changed", semester: 1, creditsL: 3, marksPlan: JSON.stringify(PRACTICAL) }, select: { id: true } })).id;
    const session = await sat("ZZ Changed under the hand", [id], { students: [s1] });
    const seat = (await db.examForm.findFirstOrThrow({ where: { sessionId: session, studentMembershipId: s1 }, select: { student: { select: { studentCode: true } } } })).student.studentCode;
    const tables = [PRACTICAL, planOf([["TW", IN, 25, "ZZ Term work"], ["PR", EX, 50, "ZZ Practical"]]), null];
    const works = [() => type("ctrl", session, id, [s1, "PR", 20]), () => importMarks(c.ctx("ctrl"), session, `SEAT_NO,COURSE_CODE,PART,MARKS\n${seat},${code},PR,20`)];
    for (const [i, work] of works.entries()) {
      let doing: Promise<unknown> = Promise.resolve();
      await db.$transaction(async (tx) => {
        // The work has read the course and waits for the session; the office saves now.
        await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${session} FOR UPDATE`;
        doing = refusalOf(work());
        await new Promise((r) => setTimeout(r, 800));
        await tx.course.update({ where: { id }, data: { marksPlan: tables[i + 1] ? JSON.stringify(tables[i + 1]) : null } });
      }, { timeout: 15_000 });
      expect(await doing).toMatchObject({ key: "examCell.refuseTableChanged", status: 409, vars: { course: code } });
      expect(await stored(session, id, s1)).toEqual([]);
    }
  }, 30_000);

  it("theory 45 and 45 agree, practical 20 and 21 do not: the row waits, the theory stands; both at 20 and the external is 65", async () => {
    const [s1, s2] = c.students as [string, string];
    const session = await sat("ZZ Two people", [course.three], { students: [s1, s2] });
    expect(await type("ctrl", session, course.three, [s1, "TH", 45], [s1, "PR", 20])).toEqual({ matched: 0, mismatched: 0, pending: 4 });
    // The second person sees that somebody has typed, not what; the first sees their own.
    const blind = await row(session, course.three, s1, "ctrl2");
    expect(part(blind, "TH")).toMatchObject({ entry1: { milli: null, absent: false, by: "ZZ TACEC ctrl" }, entry2: null, milli: null, matched: false, carried: null });
    expect(part(await row(session, course.three, s1), "TH").entry1).toMatchObject({ milli: 45_000 });
    // The same person is never the second.
    expect(await type("ctrl", session, course.three, [s1, "TH", 45])).toEqual({ matched: 0, mismatched: 0, pending: 4 });

    // The second person types the theory one day: that part is open to both now, the practical is not.
    expect(await type("ctrl2", session, course.three, [s1, "TH", 45])).toEqual({ matched: 1, mismatched: 0, pending: 3 });
    const between = await row(session, course.three, s1, "ctrl2");
    expect(part(between, "TH")).toMatchObject({ entry1: { milli: 45_000 }, matched: true, milli: 45_000 });
    expect(part(between, "PR").entry1).toMatchObject({ milli: null });
    expect(await type("ctrl2", session, course.three, [s1, "PR", 21])).toEqual({ matched: 1, mismatched: 1, pending: 2 });
    const differ = await row(session, course.three, s1);
    expect(differ).toMatchObject({ matched: false, externalMilli: null, absent: false, sheet: { mismatches: 1 } });
    expect(part(differ, "TH")).toMatchObject({ matched: true, milli: 45_000 });
    expect(part(differ, "PR")).toMatchObject({ matched: false, milli: null, entry1: { milli: 20_000 }, entry2: { milli: 21_000 } });
    expect((await stored(session, course.three, s1))[0]).toMatchObject({ matched: false, externalMilli: null });
    // One of the four marks agreed never reads as a student done.
    expect(await progress(session, course.three)).toEqual({ courseId: course.three, code: codes.three, expected: 4, matched: 1, mismatched: 1, pending: 2, parts: 2 });

    expect(await type("ctrl2", session, course.three, [s1, "PR", 20])).toEqual({ matched: 2, mismatched: 0, pending: 2 });
    expect(await row(session, course.three, s1)).toMatchObject({ matched: true, externalMilli: 65_000, version: 1, source: "DOUBLE_ENTRY" });
    expect((await stored(session, course.three, s1)).map((m) => [m.matched, m.externalMilli, m.internalMilli])).toEqual([[true, 65_000, null]]);
    // Three of four is not done, and a third person is turned away from a part two others typed, and from no other.
    await type("ctrl", session, course.three, [s2, "TH", 50]);
    await type("ctrl2", session, course.three, [s2, "TH", 50]);
    expect(await progress(session, course.three)).toMatchObject({ expected: 4, matched: 3, pending: 1 });
    expect((await refusalOf(type("dual", session, course.three, [s2, "TH", 50]))).key).toBe("examCell.refuseThirdEntrant");
    expect(await type("dual", session, course.three, [s2, "PR", 10])).toMatchObject({ matched: 3, pending: 1 });
  });

  it("two people on two parts of one student at the same moment: neither entry is lost", async () => {
    const session = await sat("ZZ Same moment", [course.three]);
    await Promise.all([type("ctrl", session, course.three, ...c.students.map((s): Typed => [s, "TH", 40])), type("ctrl2", session, course.three, ...c.students.map((s): Typed => [s, "PR", 20]))]);
    await Promise.all([type("ctrl2", session, course.three, ...c.students.map((s): Typed => [s, "TH", 40])), type("ctrl", session, course.three, ...c.students.map((s): Typed => [s, "PR", 20]))]);
    for (const s of c.students) expect((await stored(session, course.three, s)).map((m) => [m.matched, m.externalMilli, m.version])).toEqual([[true, 60_000, 1]]);
    expect(await progress(session, course.three)).toMatchObject({ expected: 6, matched: 6, pending: 0 });
  });

  it("absent in the practical is absent there only; absent in both is absent", async () => {
    const [s1, s2] = c.students as [string, string];
    const session = await sat("ZZ Absent", [course.three], { students: [s1, s2] });
    for (const who of ["ctrl", "ctrl2"] as const) await type(who, session, course.three, [s1, "TH", 30.5], [s1, "PR", "AB"], [s2, "TH", "AB"], [s2, "PR", "AB"]);
    const one = await row(session, course.three, s1);
    expect(one).toMatchObject({ matched: true, absent: false, externalMilli: 30_500 });
    expect([part(one, "TH").absent, part(one, "PR").absent, part(one, "PR").milli]).toEqual([false, true, null]);
    expect(await row(session, course.three, s2)).toMatchObject({ matched: true, absent: true, externalMilli: null });
  });

  it("an older phone names no part: taken for one examination part, refused with the names for two", async () => {
    const s1 = c.students[0]!;
    const session = await sat("ZZ Old phone", [course.three, course.practical, c.c1], { students: [s1] });
    expect(await refusalOf(type("ctrl", session, course.three, [s1, null, 45]))).toMatchObject({ key: "examCell.refusePartNeeded", status: 422, vars: { parts: BOTH } });
    expect(await stored(session, course.three, s1)).toEqual([]);
    for (const who of ["ctrl", "ctrl2"] as const) await type(who, session, course.practical, [s1, null, 20]);
    const got = await row(session, course.practical, s1);
    // Its two entries are in the row's own places too, where that phone looks.
    expect(got).toMatchObject({ matched: true, externalMilli: 20_000, entry1: { milli: 20_000 }, entry2: { milli: 20_000 }, sheet: { externalMaxMilli: 25_000, internalMaxMilli: 25_000 } });
    // The door takes both shapes.
    const cuid = s1;
    expect(examMarksEntrySchema.parse({ courseId: course.practical, entries: [{ studentMembershipId: cuid, marks: 20 }, { studentMembershipId: cuid, marks: 20, partKey: "PR" }] }).entries.map((e) => e.partKey)).toEqual([undefined, "PR"]);
  });

  it("refused by name: over the part's own maximum, a part the college gives, a part there is not, a part of a course without a table, a student who does not sit", async () => {
    const [s1, s2] = c.students as [string, string];
    const session = await sat("ZZ Refused", [course.three, c.c1], { students: [s1] });
    expect(await refusalOf(type("ctrl", session, course.three, [s1, "PR", 25.5]))).toMatchObject({ key: "examCell.refusePartRange", vars: { part: "ZZ Practical", max: 25 } });
    expect(await refusalOf(type("ctrl", session, course.three, [s1, "IN", 20]))).toMatchObject({ key: "examCell.refusePartUnknown", vars: { part: "ZZ Tests" } });
    expect(await refusalOf(type("ctrl", session, course.three, [s1, "VV", 20]))).toMatchObject({ key: "examCell.refusePartUnknown", vars: { part: "VV" } });
    expect((await refusalOf(type("ctrl", session, c.c1, [s1, "TH", 20]))).key).toBe("examCell.refusePartUnknown");
    expect((await refusalOf(type("ctrl", session, course.three, [s2, "TH", 20]))).key).toBe("examCell.refuseNotSitting");
    // One refused mark keeps nothing of the sheet it came with.
    await refusalOf(type("ctrl", session, course.three, [s1, "TH", 20], [s1, "PR", 26]));
    expect(await stored(session, course.three, s1)).toEqual([]);
  });

  it("all marks from the college: the sheet asks for nothing, counts nothing and takes nothing", async () => {
    const s1 = c.students[0]!;
    const session = await sat("ZZ Term work", [course.termWork], { students: [s1] });
    expect((await row(session, course.termWork, s1)).sheet).toMatchObject({ parts: [], canEnter: false, mismatches: 0 });
    expect(await progress(session, course.termWork)).toMatchObject({ expected: 0, matched: 0, pending: 0, parts: 0 });
    expect((await refusalOf(type("ctrl", session, course.termWork, [s1, null, 20]))).key).toBe("examCell.refuseNoExamPart");
  });

  it("a mark first typed before the course had its table is its one part's: the second person ends it", async () => {
    const s1 = c.students[0]!;
    const session = await sat("ZZ Before the table", [course.practical], { students: [s1] });
    await db.course.update({ where: { id: course.practical }, data: { marksPlan: null } });
    await type("ctrl", session, course.practical, [s1, null, 20]);
    await db.course.update({ where: { id: course.practical }, data: { marksPlan: JSON.stringify(PRACTICAL) } });
    expect(part(await row(session, course.practical, s1), "PR").entry1).toMatchObject({ milli: 20_000, by: "ZZ TACEC ctrl" });
    expect(await type("ctrl2", session, course.practical, [s1, "PR", 20])).toEqual({ matched: 1, mismatched: 0, pending: 0 });
    expect((await stored(session, course.practical, s1))[0]).toMatchObject({ matched: true, externalMilli: 20_000 });
  });

  it("who may: the principal reads and does not type, a teacher and a student neither, another college's controller finds nothing", async () => {
    const s1 = c.students[0]!;
    const session = await sat("ZZ Who", [course.three], { students: [s1] });
    const entry = { courseId: course.three, entries: [{ studentMembershipId: s1, partKey: "TH", marks: 40, absent: false }] };
    expect((await marksSheet(c.ctx("principal"), session, course.three)).canEnter).toBe(false);
    for (const [who, role] of [["principal", "PRINCIPAL"], ["principal", "FACULTY"], ["s1", "STUDENT"]] as const) expect((await refusalOf(enterMarks(c.ctx(who, role), session, entry))).key).toMatch(/^access\./);
    for (const [who, role] of [["principal", "FACULTY"], ["s1", "STUDENT"]] as const) expect((await refusalOf(marksSheet(c.ctx(who, role), session, course.three))).key).toMatch(/^access\./);
    await expect(marksSheet(other.ctx("ctrl"), session, course.three)).rejects.toThrow();
    await expect(enterMarks(other.ctx("ctrl"), session, entry)).rejects.toThrow();
    await expect(importMarks(other.ctx("ctrl"), session, "PRN,COURSE_CODE,PART,MARKS\nP1,C1,TH,40")).rejects.toThrow();
    const theirs = await other.session("ZZ Theirs");
    expect((await refusalOf(marksSheet(other.ctx("ctrl"), theirs, course.three))).key).toBe("examCell.refuseCourse");
    expect(await stored(session, course.three, s1)).toEqual([]);
  });
});

describe("sitting again", () => {
  it("theory 30 carried: shown with its session, cannot be typed; the practical at 12 makes 42, and only what was sat is stored", async () => {
    const [s1, s2] = [again, c.students[0]!];
    const may = await sat("ZZ May", [], { students: [] });
    const name = (await db.examSession.findUniqueOrThrow({ where: { id: may }, select: { name: true } })).name;
    await published(may, s1, { IN: 14, TH: 30, PR: 9 });
    const session = await sat("ZZ December", [course.three], { students: [s1, s2], kind: "SUPPLEMENTARY" });
    expect(await progress(session, course.three)).toMatchObject({ expected: 3, matched: 0, pending: 3 });
    const before = await row(session, course.three, s1);
    expect(before).toMatchObject({ matched: false, externalMilli: null });
    expect(part(before, "TH")).toEqual({ key: "TH", entry1: null, entry2: null, milli: 30_000, absent: false, matched: true, graceMilli: 0, carried: { milli: 30_000, sessionName: name } });
    expect(await refusalOf(type("ctrl", session, course.three, [s1, "PR", 12], [s1, "TH", 60]))).toMatchObject({ key: "examCell.refusePartCarried", status: 409, vars: { part: "ZZ Theory", session: name } });
    expect(await stored(session, course.three, s1)).toEqual([]);
    for (const who of ["ctrl", "ctrl2"] as const) await type(who, session, course.three, [s1, "PR", 12]);
    expect(await row(session, course.three, s1)).toMatchObject({ matched: true, externalMilli: 42_000 });
    const [mark] = await stored(session, course.three, s1);
    expect([mark!.matched, mark!.externalMilli, Object.keys(readPartMarks(mark!.partsJson)!)]).toEqual([true, 12_000, ["PR"]]);

    // The file: the practical alone is all of it; a line for the theory is refused by name and stops nothing else.
    const file = await sat("ZZ December file", [course.three], { students: [s1], kind: "SUPPLEMENTARY" });
    const seat = `ZC4${c.suffix}`;
    const r = await importMarks(c.ctx("ctrl"), file, ["SEAT_NO,COURSE_CODE,PART,MARKS", `${seat},${codes.three},TH,30`, `${seat},${codes.three},PR,12`].join("\n"));
    expect(r).toMatchObject({ created: 1, unmatched: [{ line: 2, key: `${seat}/${codes.three}/TH`, reason: `ZZ Theory is carried from ${name} and is not given again.` }] });
    expect((await stored(file, course.three, s1))[0]).toMatchObject({ matched: true, externalMilli: 12_000, source: "IMPORT" });
    // The page: the carried mark in words, one box, and none for the theory.
    const sheet = await marksSheet(c.ctx("ctrl"), session, course.three);
    const html = renderToStaticMarkup(PartSheet({ t, sessionId: session, sheet, parts: sheet.parts!, back: "/exam-cell" }));
    expect(html).toContain(`30, carried from ${name}`);
    expect([html.includes(`name="marks_${s1}_PR"`), html.includes(`name="marks_${s1}_TH"`), html.includes(`name="marks_${s2}_TH"`)]).toEqual([true, false, true]);
  });

  it("failed only inside: both papers are carried, nothing is asked or counted, and a new college figure in the file is enough", async () => {
    const june = await sat("ZZ June", [], { students: [] });
    const s1 = c.students[1]!;
    await published(june, s1, { IN: 9, TH: 40, PR: 20 });
    const session = await sat("ZZ Inside", [course.three], { students: [s1], kind: "SUPPLEMENTARY" });
    expect(await progress(session, course.three)).toMatchObject({ expected: 0, matched: 0, pending: 0, parts: 2 });
    expect(await row(session, course.three, s1)).toMatchObject({ matched: true, absent: false, externalMilli: 60_000 });
    expect((await refusalOf(type("ctrl", session, course.three, [s1, "PR", 21]))).key).toBe("examCell.refusePartCarried");
    expect(await importMarks(c.ctx("ctrl"), session, `SEAT_NO,COURSE_CODE,PART,MARKS\nZC2${c.suffix},${codes.three},IN,15`)).toMatchObject({ created: 1, unmatched: [] });
    expect((await stored(session, course.three, s1))[0]).toMatchObject({ internalMilli: 15_000, externalMilli: null, absent: false, matched: true });
    expect(await row(session, course.three, s1)).toMatchObject({ matched: true, internalMilli: 15_000, externalMilli: 60_000 });
    // The later cases take this student as sitting for the first time.
    await db.resultRun.deleteMany({ where: { schoolId: c.id, sessionId: june } });
  });
});

describe("the university's file by part", () => {
  const seat = (n: number) => `ZC${n}${c.suffix}`;
  const lines = (...rows: string[]) => ["PRN,SEAT_NO,COURSE_CODE,INTERNAL,EXTERNAL,PART,MARKS", ...rows].join("\n");
  const ln = (n: number, code: string, partName: string, marks: string | number) => `,${seat(n)},${codes[code]},,,${partName},${marks}`;

  it("a line for each part makes one mark; theory without the practical is unmatched and nothing is stored; the course without a table beside them reads as before", async () => {
    const [s1, s2, s3] = c.students as [string, string, string];
    const session = await sat("ZZ File", [course.three, c.c1]);
    const c1 = (await db.course.findUniqueOrThrow({ where: { id: c.c1 }, select: { code: true } })).code;
    const text = lines(ln(1, "three", "TH", 45), ln(1, "three", "zz practical", 20), ln(2, "three", "TH", 45), ln(3, "three", "TH", "AB"), ln(3, "three", "PR", "AB"), `,${seat(1)},${c1},22,55,,`, `,${seat(2)},${c1},,,TH,55`);
    const r = await importMarks(c.ctx("ctrl"), session, text);
    expect([r.created, r.updated, r.unchanged]).toEqual([3, 0, 0]);
    expect(r.unmatched).toEqual([
      { line: 8, key: `${seat(2)}/${c1}/TH`, reason: en.examCell.importNotInParts },
      { line: 4, key: `${seat(2)}/${codes.three}/TH`, reason: "Nothing was stored for this student in this course, as there is no mark to use for ZZ Practical." },
    ]);
    expect(importReport(t, r)).toContain("Line 4");
    expect((await stored(session, course.three, s1))[0]).toMatchObject({ matched: true, externalMilli: 65_000, internalMilli: null, absent: false, source: "IMPORT", version: 1 });
    expect(await stored(session, course.three, s2)).toEqual([]);
    expect((await stored(session, course.three, s3))[0]).toMatchObject({ matched: true, externalMilli: null, absent: true });
    expect((await stored(session, c.c1, s1))[0]).toMatchObject({ internalMilli: 22_000, externalMilli: 55_000, matched: true, partsJson: null });
    expect(await progress(session, course.three)).toMatchObject({ expected: 6, matched: 4, mismatched: 0, pending: 2 });

    // The same file again changes nothing; one part changed is the row rewritten, whole.
    expect(await importMarks(c.ctx("ctrl"), session, lines(ln(1, "three", "TH", 45), ln(1, "three", "PR", 20)))).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
    expect(await importMarks(c.ctx("ctrl"), session, lines(ln(1, "three", "TH", 46), ln(1, "three", "PR", 20)))).toMatchObject({ updated: 1 });
    expect((await stored(session, course.three, s1)).map((m) => [m.version, m.externalMilli])).toEqual([[1, 66_000]]);
    expect((await refusalOf(type("ctrl", session, course.three, [s1, "TH", 45]))).key).toBe("examCell.refuseImported");
    // The college's own figure in the file is kept where one part of the college's can hold it.
    await importMarks(c.ctx("ctrl"), session, lines(ln(1, "three", "TH", 46), ln(1, "three", "PR", 20), ln(1, "three", "IN", 25)));
    expect((await stored(session, course.three, s1))[0]).toMatchObject({ internalMilli: 25_000, externalMilli: 66_000 });
  });

  it("nothing of a student is stored on a line that cannot be used, and each reason is said", async () => {
    const s1 = c.students[0]!;
    const session = await sat("ZZ Bad lines", [course.three, course.diploma, course.termWork], { students: [s1] });
    const reasons = async (...rows: string[]) => {
      const r = await importMarks(c.ctx("ctrl"), session, lines(...rows));
      expect([r.created, r.updated]).toEqual([0, 0]);
      return r.unmatched.map((u) => [u.line, u.reason]);
    };
    const none = (parts: string) => `Nothing was stored for this student in this course, as there is no mark to use for ${parts}.`;
    expect(await reasons(ln(1, "three", "TH", 45), ln(1, "three", "PR", 26))).toEqual([[3, "ZZ Practical is over its maximum of 25."], [2, none("ZZ Practical")]]);
    expect(await reasons(ln(1, "three", "TH", 45), ln(1, "three", "PR", "x"))).toEqual([[3, en.examCell.importBadMarks], [2, none("ZZ Practical")]]);
    expect(await reasons(ln(1, "three", "TH", 45), ln(1, "three", "PR", 20), ln(1, "three", "TH", 46))).toEqual([[4, "ZZ Theory is given twice, with different marks."], [2, none("ZZ Theory")]]);
    expect(await reasons(ln(1, "three", "TH", 45), ln(1, "three", "PR", 20), ln(1, "three", "IN", 31))).toEqual([[4, "ZZ Tests is over its maximum of 30."], [2, none("ZZ Tests")]]);
    expect(await reasons(ln(1, "three", "VV", 20))).toEqual([[2, "This course has no part called VV. Its parts are ZZ Tests, ZZ Theory, ZZ Practical."]]);
    expect(await reasons(`,${seat(1)},${codes.three},20,,TH,45`)).toEqual([[2, en.examCell.importPartAlone]]);
    expect(await reasons(ln(1, "termWork", "TW", "AB"))).toEqual([[2, en.examCell.importBadMarks]]);
    // A file without the two columns: refused with the names where there is more than one part of a kind.
    expect(await reasons(`,${seat(1)},${codes.three},20,45,,`)).toEqual([[2, `This course is marked in parts: ${BOTH}. Give one line for each, with the columns PART and MARKS.`]]);
    expect(await reasons(`,${seat(1)},${codes.diploma},20,45,,`)).toEqual([[2, "This course is marked in parts: ZZ Theory. Give one line for each, with the columns PART and MARKS."]]);
    expect(await reasons(ln(1, "diploma", "SA", 45), ln(1, "diploma", "SLA", 20))).toEqual([[3, "ZZ Self-learning comes from the marks the HOD locks, not from this file."], [2, none("ZZ Self-learning")]]);
    expect(await stored(session, course.three, s1)).toEqual([]);
  });

  it("PART is the short code or the name the office wrote, and never the key beneath it; one that two parts share is refused, not guessed", async () => {
    const s1 = c.students[0]!;
    // The college's term work has the key PR, which is the short code of the examination's practical; two practicals share a name.
    const plan = { ...THREE, parts: [["PR", IN, 25, "ZZ Term work", "TW"], ["P2", EX, 25, "ZZ Practical", "PR"], ["P3", EX, 25, "ZZ Practical", "PR2"]].map(([key, givenBy, max, name, short]) => ({ ...THREE.parts[0]!, key, givenBy, max, name, short })) };
    const code = `ZMSH${c.suffix}`;
    const { id } = await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code, name: "ZZ short", semester: 1, creditsL: 3, marksPlan: JSON.stringify(marksPlanSchema.parse(plan)) }, select: { id: true } });
    const session = await sat("ZZ Short codes", [id], { students: [s1] });
    const line = (name: string, marks: number) => `,${seat(1)},${code},,,${name},${marks}`;
    const twice = await importMarks(c.ctx("ctrl"), session, lines(line("PR2", 15), line("ZZ Practical", 20)));
    expect([twice.created, twice.unmatched[0]!.reason]).toEqual([0, "More than one part of this course is called ZZ Practical. Write a name or a short code that only one part has."]);
    expect(await stored(session, id, s1)).toEqual([]);
    expect(await importMarks(c.ctx("ctrl"), session, lines(line("PR", 20), line("PR2", 15)))).toMatchObject({ created: 1, unmatched: [] });
    const [mark] = await stored(session, id, s1);
    expect([mark!.internalMilli, readPartMarks(mark!.partsJson)!.P2!.milli, readPartMarks(mark!.partsJson)!.P3!.milli]).toEqual([null, 20_000, 15_000]);
  });

  it("the old file works for 25 and 25, and marks typed by hand are not written over", async () => {
    const [s1, s2] = c.students as [string, string];
    const session = await sat("ZZ Old file", [course.practical], { students: [s1, s2] });
    await type("ctrl", session, course.practical, [s2, "PR", 11]);
    const r = await importMarks(c.ctx("ctrl"), session, ["SEAT_NO,COURSE_CODE,INTERNAL,EXTERNAL", `${seat(1)},${codes.practical},20,20`, `${seat(2)},${codes.practical},20,20`].join("\n"));
    expect(r).toMatchObject({ created: 1, unmatched: [{ line: 3, reason: en.examCell.importAlreadyEntered }] });
    expect((await stored(session, course.practical, s1))[0]).toMatchObject({ internalMilli: 20_000, externalMilli: 20_000, matched: true });
    expect(part(await row(session, course.practical, s1), "PR")).toMatchObject({ milli: 20_000, matched: true });
    expect((await importMarks(c.ctx("ctrl"), session, `SEAT_NO,COURSE_CODE,INTERNAL,EXTERNAL\n${seat(1)},${codes.practical},20,26`)).unmatched[0]!.reason).toBe("ZZ Practical is over its maximum of 25.");
  });

  it("after publication a changed part is a new version, the old one kept", async () => {
    const s1 = c.students[0]!;
    const session = await sat("ZZ After", [course.three], { students: [s1] });
    await importMarks(c.ctx("ctrl"), session, lines(ln(1, "three", "TH", 45), ln(1, "three", "PR", 20)));
    await db.resultRun.create({ data: { schoolId: c.id, sessionId: session, number: 1, status: "PUBLISHED", computedAt: new Date(), computedByUserId: c.user.ctrl!, publishedAt: new Date() } });
    expect(await importMarks(c.ctx("ctrl"), session, lines(ln(1, "three", "TH", 45), ln(1, "three", "PR", 22)))).toMatchObject({ created: 1 });
    const all = await stored(session, course.three, s1);
    expect(all.map((m) => [m.version, m.externalMilli, readPartMarks(m.partsJson)!.PR!.milli])).toEqual([[1, 65_000, 20_000], [2, 67_000, 22_000]]);
    expect(await row(session, course.three, s1)).toMatchObject({ version: 2, externalMilli: 67_000, sheet: { canEnter: false } });
    expect((await refusalOf(type("ctrl", session, course.three, [s1, "PR", 23]))).key).toBe("examCell.refusePublishedUseCorrection");
  });
});

describe("approved grace after a second file (TA-069)", () => {
  /** The college's figure, the parts sat, and 2 marks of grace on one of them, as the principal's approval leaves them. */
  async function graced(session: string, student: string, partKey: string) {
    const first = (await stored(session, course.three, student)).at(-1)!;
    const parts = readPartMarks(first.partsJson)!;
    const of = { schoolId: c.id, sessionId: session, courseId: course.three, studentMembershipId: student };
    await db.examGrace.create({ data: { ...of, partKey, graceMilli: 2_000, rule: "TO_PASS", status: "APPROVED", reason: "ZZ", proposedByUserId: c.user.ctrl! } });
    await db.examMark.create({ data: { ...of, internalMilli: first.internalMilli, externalMilli: first.externalMilli, absent: false, matched: true, graceMilli: 2_000, partsJson: JSON.stringify({ ...parts, [partKey]: { ...parts[partKey]!, graceMilli: 2_000 } }), source: "GRACE", version: 2, reason: "ZZ", enteredByUserId: c.user.ctrl! } });
  }
  const now = async (session: string, student: string) => {
    const m = (await stored(session, course.three, student)).at(-1)!;
    return [m.version, m.externalMilli, m.graceMilli, Object.fromEntries(Object.entries(readPartMarks(m.partsJson)!).map(([k, p]) => [k, p.graceMilli]))];
  };
  const file = (session: string, seatNo: string, marks: Record<string, number>) => importMarks(c.ctx("ctrl"), session, ["SEAT_NO,COURSE_CODE,PART,MARKS", ...Object.entries(marks).map(([k, m]) => `${seatNo},${codes.three},${k},${m}`)].join("\n"));

  it("stays on the theory while only the practical changes, and comes off, that part's alone, once the theory passes without it", async () => {
    const student = c.students[1]!;
    const session = await sat("ZZ Grace", [course.three], { students: [student] });
    const seatNo = `ZC2${c.suffix}`;
    await file(session, seatNo, { IN: 20, TH: 26, PR: 20 });
    await graced(session, student, "TH");
    expect(await file(session, seatNo, { IN: 20, TH: 26, PR: 22 })).toMatchObject({ created: 1, unmatched: [] });
    expect(await now(session, student)).toEqual([3, 48_000, 2_000, { TH: 2_000, PR: 0 }]);
    await file(session, seatNo, { IN: 20, TH: 28, PR: 22 });
    expect(await now(session, student)).toEqual([4, 50_000, 0, { TH: 0, PR: 0 }]);
  });

  it("is judged with the marks carried from the earlier session", async () => {
    const student = c.students[2]!;
    const seatNo = `ZC3${c.suffix}`;
    const may = await sat("ZZ Grace May", [], { students: [] });
    await published(may, student, { IN: 14, TH: 30, PR: 7 });
    const session = await sat("ZZ Grace December", [course.three], { students: [student], kind: "SUPPLEMENTARY" });
    await file(session, seatNo, { IN: 14, PR: 8 });
    await graced(session, student, "PR");
    expect(await file(session, seatNo, { IN: 15, PR: 8 })).toMatchObject({ created: 1, unmatched: [] });
    expect(await now(session, student)).toEqual([3, 8_000, 2_000, { PR: 2_000 }]);
    await db.resultRun.deleteMany({ where: { schoolId: c.id, sessionId: may } });
  });
});

describe("a course without a table", () => {
  it("has no word of parts in its sheet, its progress or its stored mark, and is typed and counted by student as before", async () => {
    const [s1, s2] = c.students as [string, string];
    const session = await sat("ZZ Plain", [c.c1], { students: [s1, s2] });
    await type("ctrl", session, c.c1, [s1, null, 45], [s2, null, 45]);
    expect(await type("ctrl2", session, c.c1, [s1, null, 45])).toEqual({ matched: 1, mismatched: 0, pending: 1 });
    const sheet = await marksSheet(c.ctx("ctrl"), session, c.c1);
    expect("parts" in sheet).toBe(false);
    expect(sheet.rows.some((r) => "parts" in r)).toBe(false);
    expect(sheet.rows[0]).toMatchObject({ entry1: { milli: 45_000 }, entry2: { milli: 45_000 }, externalMilli: 45_000, matched: true, internalMilli: 20_000, internalLocked: true });
    expect(await progress(session, c.c1)).toEqual({ courseId: c.c1, code: sheet.code, expected: 2, matched: 1, mismatched: 0, pending: 1 });
    expect((await stored(session, c.c1, s1))[0]).toMatchObject({ entry1Milli: 45_000, entry2Milli: 45_000, partsJson: null });
  });
});

describe("the page", () => {
  const page = async (session: string, courseId: string) => renderToStaticMarkup(await MarksPage({ params: Promise.resolve({ sessionId: session }), searchParams: Promise.resolve({ course: courseId }) }));
  it("has a box for each part and posts them by part; a session without a table shows the page it had, with no word of parts", async () => {
    __resetCookies();
    __setHeaders({});
    await createSession(c.user.ctrl!, { schoolId: c.id, role: "EXAM_CONTROLLER" });
    const s1 = c.students[0]!;
    const session = await sat("ZZ Page", [course.three, course.termWork], { students: [s1] });
    const html = await page(session, course.three);
    for (const text of ["ZZ Theory, out of 70", "ZZ Practical, out of 25", "0 of 2 agreed, counted by part, 0 disagree", en.examCell.marksFromCollege, "PART and MARKS"]) expect(html).toContain(text);
    expect(html).not.toContain("ZZ Tests");
    expect(await page(session, course.termWork)).not.toContain(en.examCell.saveEntry);
    const form = new FormData();
    for (const [name, value] of [["sessionId", session], ["courseId", course.three], ["partKey", "TH"], ["partKey", "PR"], ["studentMembershipId", s1], [`marks_${s1}_TH`, "45.5"], [`marks_${s1}_PR`, "ab"]]) form.append(name!, value!);
    await enterMarksAction({} as never, form).catch(() => undefined);
    const typed = readPartMarks((await stored(session, course.three, s1))[0]!.partsJson)!;
    expect([typed.TH!.entry1, typed.PR!.entry1]).toMatchObject([{ milli: 45_500, absent: false }, { milli: null, absent: true }]);

    const plain = await sat("ZZ Page plain", [c.c1], { students: [s1] });
    const before = await page(plain, c.c1);
    for (const text of ["External out of 70; internal out of 30", "0 of 1 agreed, 0 disagree", `name="marks_${s1}"`]) expect(before).toContain(text);
    for (const text of ["counted by part", "PART and MARKS", 'name="partKey"']) expect(before).not.toContain(text);
  });
});
