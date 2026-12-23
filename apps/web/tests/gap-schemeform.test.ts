/**
 * EXAM-01, EXAM-04, EXAM-11, setting up: the office gives a course its own table of parts and pass marks, copies it to
 * other courses, and sets a programme's most years, a class by percentage and how the programme is finished. What is
 * already published, typed or locked decides what may still change, course by course; and while the tables are shut to
 * colleges nothing is offered and everything answers as before.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActiveContext } from "@/lib/session";

const shut = vi.hoisted(() => ({ open: true }));
const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/marks-plan", async (original) => {
  const real = await original<typeof import("@/lib/marks-plan")>();
  return { ...real, SHIPPED_OPEN: real.MARKS_PLAN_OPEN, get MARKS_PLAN_OPEN() { return shut.open; } };
});
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), redirect: (to: string) => { throw new Error(`WENT ${to}`); }, usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<object>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<object>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast: () => undefined }) }));

import { academicsStructureSchema, courseSaveSchema, marksPlanSchema, schemeSaveSchema, type GivenBy, type MarksPlan, type PartKind, type Resit } from "@edulink/contracts";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import { saveCourseAction, saveCourseMarksAction, saveProgrammeYearsAction, saveSchemeAction } from "@/app/(app)/admin/academics/actions";
import { academicsStructure, readPassingRules, saveCourse, saveProgramme, saveScheme, structureForPhones } from "@/lib/academics";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import * as plans from "@/lib/marks-plan";
import { rowsOf, shapeRows } from "@/lib/marks-plan-form";
import { partKeys } from "@/lib/marks-plan-posted";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

type P = [key: string, givenBy: GivenBy, max: number, minPercent: number | null, head?: string | null, kind?: PartKind];
const IN = "COLLEGE" as const;
const EX = "EXAMINATION" as const;
const planOf = (parts: P[], heads: Record<string, number | null> = {}, minPercent: number | null = null, resit: Resit = "PARTS"): MarksPlan =>
  marksPlanSchema.parse({ parts: parts.map(([key, givenBy, max, min, head = null, kind = "WRITTEN"]) => ({ key, name: `ZZ ${key}`, short: key.slice(0, 8), kind, head, givenBy, max, minPercent: min })), heads: Object.entries(heads).map(([key, min]) => ({ key, name: `ZZ ${key}`, minPercent: min })), minPercent, resit });
const PRACTICAL = planOf([["TW", IN, 25, 40, null, "TERM_WORK"], ["PR", EX, 25, 40, null, "PRACTICAL"]]);
const PUNE = planOf([["CE", IN, 30, 40], ["ESE", EX, 70, 40]], {}, 40);
const THREE = planOf([["IN", IN, 30, 40], ["TH", EX, 70, 40], ["PR", EX, 25, 40, null, "PRACTICAL"]], {}, 40);

let c: College;
let other: College;
let admin: ActiveContext;
let n = 0;

const GRADES = [{ grade: "A", points: 8, minPercent: 60 }, { grade: "P", points: 4, minPercent: 40 }, { grade: "F", points: 0, minPercent: 0 }];
const RULES = { minPercentPerCourse: 40, atktLimit: 2, totalCredits: 120, internalMax: 30, externalMax: 70, minTermCredits: 0, maxTermCredits: 30 };
const PERCENT = { classBy: "PERCENT", percentBands: [{ cls: "FIRST", minPercent: 60 }, { cls: "PASS", minPercent: 40 }], subjectDistinctionPercent: 75, finishBy: "COURSES" };
const newScheme = async (rules: Record<string, unknown> = {}, grades = GRADES) => (await db.scheme.create({ data: { schoolId: c.id, programmeId: c.programmeId, name: `ZZ Setting ${(n += 1)}`, effectiveYear: 2026, passingRules: JSON.stringify({ ...RULES, ...rules }), gradingTable: JSON.stringify(grades) }, select: { id: true } })).id;
const newCourse = async (schemeId: string, plan: MarksPlan | null = null, over: Record<string, unknown> = {}) => (await db.course.create({ data: { schoolId: c.id, schemeId, code: `ZZS${(n += 1)}${c.suffix}`, name: "ZZ Workshop", semester: 1, creditsL: 3, marksPlan: plan && JSON.stringify(plan), ...over }, select: { id: true } })).id;
/** A course as a caller sends it back, with what is changed. */
async function sent(id: string, over: Record<string, unknown> = {}) {
  const k = await db.course.findUniqueOrThrow({ where: { id } });
  return courseSaveSchema.parse({ id, schemeId: k.schemeId, code: k.code, name: k.name, semester: k.semester, creditsL: k.creditsL, creditsT: k.creditsT, creditsP: k.creditsP, kind: k.kind, outcomes: JSON.parse(k.outcomes), ...over });
}
const save = async (id: string, over: Record<string, unknown> = {}, ctx = admin) => saveCourse(ctx, await sent(id, over));
const schemeInput = (id: string, rules: Record<string, unknown>, gradingTable = GRADES) => schemeSaveSchema.parse({ id, programmeId: c.programmeId, name: `ZZ Setting ${id}`, effectiveYear: 2026, gradingTable, passingRules: { ...RULES, ...rules } });
const stored = async (id: string) => plans.readMarksPlan((await db.course.findUniqueOrThrow({ where: { id }, select: { marksPlan: true } })).marksPlan);
const rulesIn = async (id: string) => readPassingRules((await db.scheme.findUniqueOrThrow({ where: { id }, select: { passingRules: true } })).passingRules);
const code = async (id: string) => (await db.course.findUniqueOrThrow({ where: { id }, select: { code: true } })).code;
/** A result of the course that came out, or was replaced since by a corrected one. */
async function publish(courseId: string, status = "PUBLISHED", client: Pick<typeof db, "resultRun"> = db, session?: string) {
  const sessionId = session ?? (await c.session(`ZZ Setting out ${(n += 1)}`, { students: [], courses: [] }));
  await client.resultRun.create({ data: { schoolId: c.id, sessionId, number: 1, status, computedByUserId: c.user.ctrl!, publishedAt: new Date(), courses: { create: { schoolId: c.id, studentMembershipId: c.students[0]!, courseId, creditsTenths: 30, internalMilli: 20_000, externalMilli: 40_000, totalMilli: 60_000, maxMilli: 100_000, grade: "A", pointsTenths: 80, status: "PASS" } } } });
}
async function lock(courseId: string, outOf: number) {
  const offeringId = (await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId }, select: { id: true } })).id;
  await db.internalLock.create({ data: { schoolId: c.id, offeringId, termId: c.term, outOf, totalsJson: "[]", lockedByUserId: c.user.ctrl! } });
}
const typed = async (courseId: string, data: Record<string, unknown>, version = 1, session?: string) => {
  const sessionId = session ?? (await c.session(`ZZ Setting typed ${(n += 1)}`, { students: [], courses: [] }));
  await db.examMark.create({ data: { schoolId: c.id, sessionId, courseId, studentMembershipId: c.students[0]!, source: "DOUBLE_ENTRY", enteredByUserId: c.user.ctrl!, version, ...data } });
  return sessionId;
};

beforeAll(async () => {
  [c, other] = await Promise.all([makeCollege("GapSchemeform"), makeCollege("GapSchemeformB")]);
  const id = (await db.membership.create({ data: { userId: c.user.ctrl2!, schoolId: c.id, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  admin = { ...c.ctx("ctrl2", "ADMIN"), membershipId: id };
}, 120_000);
beforeEach(() => {
  shut.open = true;
  who.ctx = admin;
});
afterAll(async () => {
  for (const x of [c, other]) if (x) await x.drop();
  await db.$disconnect();
}, 120_000);

describe("a course's own table", () => {
  it("is kept, read back by the structure and a phone, stays with a save that leaves it out, and null goes back to the scheme's", async () => {
    const id = await newCourse(await newScheme());
    await save(id, { marksPlan: PRACTICAL });
    expect(await stored(id)).toEqual(PRACTICAL);
    const read = academicsStructureSchema.parse(structureForPhones(await academicsStructure(admin)));
    expect(read.courses.find((k) => k.id === id)).toMatchObject({ marksPlan: PRACTICAL, noCredit: false });
    await save(id, { name: "ZZ Workshop two" });
    expect(await stored(id)).toEqual(PRACTICAL);
    expect((await db.course.findUniqueOrThrow({ where: { id } })).name).toBe("ZZ Workshop two");
    await save(id, { marksPlan: null });
    expect(await stored(id)).toBeNull();
    // A new course may bring its table with it.
    const made = await saveCourse(admin, courseSaveSchema.parse({ schemeId: await newScheme(), code: `ZZNEW${c.suffix}`, name: "ZZ New", semester: 1, creditsL: 3, creditsT: 0, creditsP: 0, kind: "CORE", outcomes: [], marksPlan: PUNE }));
    expect(await stored(made.id)).toEqual(PUNE);
    expect((await db.auditLog.findFirstOrThrow({ where: { schoolId: c.id, targetId: made.id } })).meta).toContain("\"college\":30");
  });

  it("goes to the ticked courses of the same scheme, all or none", async () => {
    const s = await newScheme();
    const [a, b, d] = [await newCourse(s), await newCourse(s), await newCourse(s)];
    await save(a, { marksPlan: PRACTICAL, copyTo: [b, a] });
    expect([await stored(a), await stored(b), await stored(d)]).toEqual([PRACTICAL, PRACTICAL, null]);
    // One of them has a result out: nothing is saved, and the sentence names it.
    await publish(d);
    expect(await refusalOf(save(a, { marksPlan: PUNE, copyTo: [b, d] }))).toMatchObject({ key: "academics.refusePlanPublished", status: 409, vars: { code: await code(d) } });
    expect([await stored(a), await stored(b)]).toEqual([PRACTICAL, PRACTICAL]);
    // Another scheme's course, and another college's, are not found, and are not touched.
    for (const stranger of [await newCourse(await newScheme()), other.c1]) {
      expect(await refusalOf(save(a, { marksPlan: PUNE, copyTo: [stranger] }))).toMatchObject({ key: "access.entryNotFound" });
      expect(await stored(stranger)).toBeNull();
    }
  });

  it("is the office's to set and nobody else's, in its own college", async () => {
    const id = await newCourse(await newScheme());
    for (const role of ["PRINCIPAL", "HOD", "FACULTY", "EXAM_CONTROLLER", "STUDENT", "PARENT"]) expect(await refusalOf(save(id, { marksPlan: PUNE }, { ...admin, role } as ActiveContext)), role).toMatchObject({ key: "access.wrongRoleForThisAction" });
    const stranger = (await db.membership.create({ data: { userId: other.user.ctrl2!, schoolId: other.id, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
    const theirs = { ...other.ctx("ctrl2", "ADMIN"), membershipId: stranger };
    expect(await refusalOf(save(id, { marksPlan: PUNE }, theirs))).toMatchObject({ key: "academics.refuseUnknownScheme" });
    expect(await refusalOf(save(id, { marksPlan: PUNE, schemeId: other.schemeId }, theirs))).toMatchObject({ key: "access.entryNotFound" });
    expect(await stored(id)).toBeNull();
  });

  it("two parts of one short code, of one name, or one named as another's code are refused: a result file could not say which it means", async () => {
    const id = await newCourse(await newScheme());
    const alike = [(first: boolean) => ({ short: first ? "th" : "TH" }), (first: boolean) => ({ name: first ? "zz Theory" : "ZZ theory " }), (first: boolean) => (first ? { short: "ONE" } : { name: "One" })];
    for (const as of alike) {
      const twice = { ...PUNE, parts: PUNE.parts.map((p) => ({ ...p, ...as(p.key === "CE") })) };
      expect(await refusalOf(save(id, { marksPlan: twice }))).toMatchObject({ key: "academics.refusePlanShortTwice" });
    }
  });
});

describe("the freeze, course by course", () => {
  it("a published result: the table is not changed, removed or added, also once a corrected run replaced it; the rest of the course may be, and a later semester's course is free", async () => {
    const s = await newScheme();
    for (const status of ["PUBLISHED", "SUPERSEDED"]) {
      const [own, plain] = [await newCourse(s, PUNE), await newCourse(s)];
      for (const id of [own, plain]) await publish(id, status);
      for (const marksPlan of [null, THREE, { ...PUNE, minPercent: 45 }, { ...PUNE, resit: "COURSE" }]) expect(await refusalOf(save(own, { marksPlan }))).toMatchObject({ key: "academics.refusePlanPublished", status: 409 });
      expect(await refusalOf(save(plain, { marksPlan: PUNE }))).toMatchObject({ key: "academics.refusePlanPublished" });
      await save(own, { marksPlan: PUNE, name: "ZZ Same table" });
      await save(plain, { marksPlan: null, name: "ZZ Still none" });
      expect([await stored(own), await stored(plain)]).toEqual([PUNE, null]);
    }
    const later = await newCourse(s, null, { semester: 5 });
    await save(later, { marksPlan: THREE });
    expect(await stored(later)).toEqual(THREE);
  });

  it("a published course does not go to another scheme, whose pass mark it would take, with a table or without; an unpublished one does", async () => {
    const id = await newCourse(await newScheme(), PRACTICAL);
    const next = await newScheme({ minPercentPerCourse: 45 }, [{ grade: "P", points: 4, minPercent: 40 }, { grade: "F", points: 0, minPercent: 0 }]);
    await publish(id);
    expect(await refusalOf(save(id, { schemeId: next }))).toMatchObject({ key: "academics.refusePlanPublished" });
    const plain = await newCourse(await newScheme());
    await save(plain, { schemeId: next });
    await publish(plain);
    expect(await refusalOf(save(plain, { schemeId: await newScheme() }))).toMatchObject({ key: "academics.refusePlanPublished", status: 409 });
    expect((await db.course.findUniqueOrThrow({ where: { id: plain } })).schemeId).toBe(next);
  });

  it("a mark typed: no part comes or goes, the college's maximum stands, and 24 typed holds the paper at 24 or more; pass marks may still change", async () => {
    const id = await newCourse(await newScheme(), PRACTICAL);
    await typed(id, { entry1Milli: 24_000, entry1ByUserId: c.user.ctrl });
    const at = (max: number, inside = 25) => ({ ...PRACTICAL, parts: PRACTICAL.parts.map((p) => ({ ...p, max: p.key === "PR" ? max : inside })) });
    expect(await refusalOf(save(id, { marksPlan: at(20) }))).toMatchObject({ key: "academics.refusePlanBelowMark", status: 409, vars: { part: "ZZ PR", marks: 24 } });
    await save(id, { marksPlan: at(24) });
    expect(await refusalOf(save(id, { marksPlan: at(24, 30) }))).toMatchObject({ key: "academics.refusePlanInsideMax", vars: { max: 25 } });
    expect(await refusalOf(save(id, { marksPlan: null }))).toMatchObject({ key: "academics.refusePlanPartsStand" });
    const [tw, pr] = PRACTICAL.parts as [MarksPlan["parts"][number], MarksPlan["parts"][number]];
    for (const parts of [[tw], [tw, pr, { ...pr, key: "VV", name: "ZZ viva", short: "VV" }], [tw, { ...pr, key: "PX" }], [tw, { ...pr, givenBy: IN }]]) expect(await refusalOf(save(id, { marksPlan: { ...PRACTICAL, parts } }))).toMatchObject({ key: "academics.refusePlanPartsStand" });
    const softer = { ...at(24), parts: at(24).parts.map((p) => ({ ...p, minPercent: 50, name: `${p.name} two` })), minPercent: 50, resit: "COURSE" };
    await save(id, { marksPlan: softer });
    expect(await stored(id)).toEqual(softer);
  });

  it("marks by part are held part by part, an absence alone keeps the parts, and a wrong mark corrected no longer binds", async () => {
    const entry = (milli: number | null) => ({ milli, absent: milli === null, byUserId: c.user.ctrl!, at: "2027-05-20T05:00:00.000Z" });
    const id = await newCourse(await newScheme(), THREE);
    await typed(id, { partsJson: JSON.stringify({ TH: { entry1: entry(45_000), entry2: entry(45_000), milli: 45_000, absent: false, matched: true, graceMilli: 0 }, PR: { entry1: entry(20_000), entry2: entry(21_000), milli: null, absent: false, matched: false, graceMilli: 0 } }) });
    const at = (th: number, pr: number) => ({ ...THREE, parts: THREE.parts.map((p) => ({ ...p, max: p.key === "TH" ? th : p.key === "PR" ? pr : p.max })) });
    expect(await refusalOf(save(id, { marksPlan: at(44, 25) }))).toMatchObject({ key: "academics.refusePlanBelowMark", vars: { part: "ZZ TH", marks: 45 } });
    expect(await refusalOf(save(id, { marksPlan: at(45, 20) }))).toMatchObject({ key: "academics.refusePlanBelowMark", vars: { part: "ZZ PR", marks: 21 } });
    await save(id, { marksPlan: at(45, 21) });

    const away = await newCourse(await newScheme(), PRACTICAL);
    await typed(away, { entry1Absent: true, entry1ByUserId: c.user.ctrl });
    expect(await refusalOf(save(away, { marksPlan: null }))).toMatchObject({ key: "academics.refusePlanPartsStand" });

    // 60 typed twice for a paper out of 60 that is really out of 50, then corrected to 50.
    const wrong = await newCourse(await newScheme(), planOf([["CE", IN, 30, 40], ["ESE", EX, 60, 40]]));
    const session = await typed(wrong, { entry1Milli: 60_000, entry2Milli: 60_000, externalMilli: 60_000, matched: true });
    const fifty = planOf([["CE", IN, 30, 40], ["ESE", EX, 50, 40]]);
    expect(await refusalOf(save(wrong, { marksPlan: fifty }))).toMatchObject({ key: "academics.refusePlanBelowMark" });
    await typed(wrong, { externalMilli: 50_000, matched: true, source: "CORRECTION" }, 2, session);
    await save(wrong, { marksPlan: fifty });
    expect(await stored(wrong)).toEqual(fifty);
  });

  it("locked at 30 without a table: one part inside of 30 and one paper is taken, 25 is not, nor two papers", async () => {
    const s = await newScheme();
    const id = await newCourse(s);
    await lock(id, 30);
    expect(await refusalOf(save(id, { marksPlan: PRACTICAL }))).toMatchObject({ key: "academics.refusePlanLockedMax", status: 409, vars: { max: 30 } });
    for (const plan of [THREE, planOf([["CE", IN, 30, 40]])]) expect(await refusalOf(save(id, { marksPlan: plan }))).toMatchObject({ key: "academics.refusePlanOnePart" });
    await save(id, { marksPlan: PUNE });
    expect(await stored(id)).toEqual(PUNE);
    // The practical of the example: 20 typed out of 25 before anybody locked anything, or both figures from the university's file.
    const practical = await newCourse(s);
    await typed(practical, { entry1Milli: 20_000, entry1ByUserId: c.user.ctrl });
    expect(await refusalOf(save(practical, { marksPlan: planOf([["TW", IN, 25, 40], ["PR", EX, 15, 40]]) }))).toMatchObject({ key: "academics.refusePlanBelowMark", vars: { marks: 20 } });
    await save(practical, { marksPlan: PRACTICAL });
    const imported = await newCourse(s);
    await typed(imported, { internalMilli: 26_000, externalMilli: 20_000, matched: true, source: "IMPORT" });
    expect(await refusalOf(save(imported, { marksPlan: PRACTICAL }))).toMatchObject({ key: "academics.refusePlanBelowMark", vars: { part: "ZZ TW", marks: 26 } });
  });

  it("a result published while the office saves: the save waits for the course and is then refused, the table's, the scheme's, and both at once", async () => {
    // Each alone too: at once, the table's save already waits behind the scheme's.
    for (const which of [["table"], ["scheme"], ["table", "scheme"]]) {
      const s = await newScheme();
      const id = await newCourse(s);
      const session = await c.session(`ZZ Setting at once ${(n += 1)}`, { students: [], courses: [] });
      const saves: Record<string, () => Promise<unknown>> = { table: () => save(id, { marksPlan: PUNE }), scheme: () => saveScheme(admin, schemeInput(s, { minPercentPerCourse: 45 })) };
      const keys: Record<string, string> = { table: "academics.refusePlanPublished", scheme: "academics.refuseRulesPublished" };
      let saving: Promise<unknown>[] = [];
      let settled = 0;
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${session} FOR UPDATE`;
        await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "id" = ${id} FOR UPDATE`;
        saving = which.map((w) => refusalOf(saves[w]!()).finally(() => { settled += 1; }));
        await new Promise((r) => setTimeout(r, 800));
        expect(settled).toBe(0);
        await publish(id, "PUBLISHED", tx as typeof db, session);
      }, { timeout: 15_000 });
      expect(await Promise.all(saving), which.join()).toMatchObject(which.map((w) => ({ key: keys[w] })));
      expect([await stored(id), (await rulesIn(s)).minPercentPerCourse]).toEqual([null, 40]);
    }
  }, 30_000);
});

describe("a table and the scheme's grades", () => {
  it("a table that could pass below the lowest passing grade is refused, and so is a grade table that would make one so", async () => {
    const s = await newScheme({ minPercentPerCourse: 50 }, [{ grade: "A", points: 8, minPercent: 50 }, { grade: "F", points: 0, minPercent: 0 }]);
    const id = await newCourse(s);
    const english = planOf([["TH", EX, 50, 40]], {}, 40, "COURSE");
    expect(await refusalOf(save(id, { marksPlan: english }))).toMatchObject({ key: "academics.refusePlanBelowGrades", status: 422 });
    // Nursing's English: the scheme first gets a grade that begins at 40.
    const forty = [{ grade: "A", points: 8, minPercent: 50 }, { grade: "P", points: 4, minPercent: 40 }, { grade: "F", points: 0, minPercent: 0 }];
    await saveScheme(admin, schemeInput(s, { minPercentPerCourse: 50 }, forty));
    await save(id, { marksPlan: english });
    expect(await refusalOf(saveScheme(admin, schemeInput(s, { minPercentPerCourse: 50 }, forty.filter((g) => g.grade !== "P"))))).toMatchObject({ key: "academics.refuseGradesBelowPlan", status: 422, vars: { code: await code(id) } });
    // A table that leaves the course's pass mark to the scheme follows it down.
    const plain = await newScheme();
    await save(await newCourse(plain), { marksPlan: planOf([["CE", IN, 30, null], ["ESE", EX, 70, null]]) });
    expect(await refusalOf(saveScheme(admin, schemeInput(plain, { minPercentPerCourse: 35 })))).toMatchObject({ key: "academics.refuseGradesBelowPlan" });
    expect((await rulesIn(plain)).minPercentPerCourse).toBe(40);
    // A course that brings its table to another scheme is held to that scheme's grades.
    const strict = await newScheme({ minPercentPerCourse: 50 }, [{ grade: "A", points: 8, minPercent: 50 }, { grade: "F", points: 0, minPercent: 0 }]);
    expect(await refusalOf(save(await newCourse(plain, PUNE), { schemeId: strict }))).toMatchObject({ key: "academics.refusePlanBelowGrades" });
  });

  it("marks locked by a course's own table do not hold the scheme's internal maximum", async () => {
    const s = await newScheme();
    await lock(await newCourse(s, PRACTICAL), 25);
    await saveScheme(admin, schemeInput(s, { internalMax: 40, externalMax: 60 }));
    expect((await rulesIn(s)).internalMax).toBe(40);
    await lock(await newCourse(s), 40);
    expect(await refusalOf(saveScheme(admin, schemeInput(s, { internalMax: 30 })))).toMatchObject({ key: "academics.refuseInternalMaxLocked", vars: { max: 40 } });
  });
});

describe("no credit, most years, and the scheme's class and finish", () => {
  it("a course of no hours says so on purpose; an older phone keeps it; it does not turn once a result is out", async () => {
    const s = await newScheme();
    const fresh = (over: Record<string, unknown>) => saveCourse(admin, courseSaveSchema.parse({ schemeId: s, code: `ZZNC${(n += 1)}${c.suffix}`, name: "ZZ No credit", semester: 1, creditsL: 0, creditsT: 0, creditsP: 0, kind: "CORE", outcomes: [], ...over }));
    expect(await refusalOf(fresh({}))).toMatchObject({ key: "academics.refuseNoCreditUnsaid", status: 422 });
    expect(await refusalOf(fresh({ noCredit: true, creditsL: 2 }))).toMatchObject({ key: "academics.refuseNoCreditHours" });
    const { id } = await fresh({ noCredit: true });
    expect((await academicsStructure(admin)).courses.find((k) => k.id === id)).toMatchObject({ credits: 0, noCredit: true });
    await save(id, { name: "ZZ Renamed" });
    expect(await refusalOf(save(id, { noCredit: false }))).toMatchObject({ key: "academics.refuseNoCreditUnsaid" });
    const credited = await newCourse(s);
    for (const k of [id, credited]) await publish(k);
    expect(await refusalOf(save(id, { creditsL: 3 }))).toMatchObject({ key: "academics.refusePlanPublished" });
    expect(await refusalOf(save(credited, { creditsL: 0, noCredit: true }))).toMatchObject({ key: "academics.refusePlanPublished" });
  });

  it("a programme's most years: not fewer than its own, kept by a save that leaves them out, taken away by null", async () => {
    const p = await db.programme.findUniqueOrThrow({ where: { id: c.programmeId } });
    const input = (over: Record<string, unknown>) => ({ id: p.id, departmentId: p.departmentId, code: p.code, name: p.name, level: "UG" as const, durationYears: 3, intake: p.intake, regulator: "UGC" as const, attendanceThreshold: 75, exitPoints: [], ...over });
    const years = async () => (await academicsStructure(admin)).programmes.find((x) => x.id === p.id)!.maxYears;
    expect(await refusalOf(saveProgramme(admin, input({ maxYears: 2 })))).toMatchObject({ key: "academics.refuseMaxYears", vars: { years: 3 } });
    await saveProgramme(admin, input({ maxYears: 3 }));
    await saveProgramme(admin, input({ maxYears: 6 }));
    await saveProgramme(admin, input({}));
    expect(await years()).toBe(6);
    await saveProgramme(admin, input({ maxYears: 5 }));
    // A longer programme with the years left out would stand above them.
    expect(await refusalOf(saveProgramme(admin, input({ durationYears: 6 })))).toMatchObject({ key: "academics.refuseMaxYears" });
    await saveProgramme(admin, input({ maxYears: null }));
    expect(await years()).toBeNull();
    expect(await refusalOf(saveProgramme(admin, { ...input({ maxYears: 2 }), id: undefined, code: `ZZMY${c.suffix}` }))).toMatchObject({ key: "academics.refuseMaxYears" });
  });

  it("who names the percentages without a distinction takes the distinction away; the published sentence says the finish stays too", async () => {
    const s = await newScheme();
    await saveScheme(admin, schemeInput(s, PERCENT));
    await saveScheme(admin, schemeInput(s, { classBy: "PERCENT", percentBands: PERCENT.percentBands }));
    expect(await rulesIn(s)).toMatchObject({ classBy: "PERCENT", finishBy: "COURSES" });
    expect((await rulesIn(s)).subjectDistinctionPercent).toBeUndefined();
    await publish(await newCourse(s));
    expect(await refusalOf(saveScheme(admin, schemeInput(s, { finishBy: "CREDITS" })))).toMatchObject({ key: "academics.refuseRulesPublished" });
    for (const [d, words] of [[en, "the way the programme is finished"], [hi, "कार्यक्रम पूरा होने का आधार"], [mr, "अभ्यासक्रम पूर्ण होण्याचा निकष"]] as const) expect(d.academics.refuseRulesPublished).toContain(words);
  });
});

describe("the Programmes page and its forms", () => {
  const formOf = (fields: Record<string, string>, copyTo: string[] = []) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    for (const id of copyTo) form.append("copyTo", id);
    return form;
  };
  const page = async (role = "ADMIN") => {
    vi.stubGlobal("React", React);
    who.ctx = { ...admin, role };
    const { default: ProgrammesPage } = await import("@/app/(app)/admin/academics/programmes/page");
    return renderToStaticMarkup((await ProgrammesPage({ searchParams: Promise.resolve({}) })) as React.ReactElement).replaceAll("&#x27;", "'");
  };

  it("the form's boxes make the table: a new part's key comes from its code and a stored part keeps its own", async () => {
    expect(partKeys([{ key: "", short: "TH-I" }, { key: "PR", short: "XX" }, { key: "", short: "pr" }, { key: "", short: "लेखी" }, { key: "", short: "2nd" }])).toEqual(["TH_I", "PR", "PR2", "P1", "ND"]);
    const s = await newScheme();
    const [id, twin] = [await newCourse(s), await newCourse(s)];
    // Theory with practical, as the shape puts it in, and the figures typed.
    const rows = shapeRows("BOTH", translator("en") as never);
    expect(rows.parts.map((p) => [p.short, p.givenBy, p.head, p.max, p.min])).toEqual([["TH-I", IN, "H1", "", ""], ["TH-E", EX, "H1", "", ""], ["PR-I", IN, "H2", "", ""], ["PR-E", EX, "H2", "", ""]]);
    const boxes = (r: typeof rows, max: number[]) => Object.fromEntries([...r.parts.flatMap((p, i) => Object.entries({ key: p.key, name: p.name, short: p.short, kind: p.kind, head: p.head, givenBy: p.givenBy, max: String(max[i]!), minPercent: p.min }).map(([k, v]) => [`part${i}${k}`, v])), ...r.heads.flatMap((h, i) => Object.entries({ key: h.key, name: h.name, minPercent: "40" }).map(([k, v]) => [`head${i}${k}`, v]))]);
    const good = { courseId: id, planHow: "OWN", planMinPercent: "", planResit: "HEADS", ...boxes(rows, [30, 70, 25, 25]) };
    expect(await saveCourseMarksAction(FORM_IDLE, formOf(good, [twin]))).toMatchObject({ ok: true });
    const plan = (await stored(id))!;
    expect(plan).toMatchObject({ minPercent: null, resit: "HEADS", heads: [{ key: "H1", name: "Theory", minPercent: 40 }, { key: "H2", minPercent: 40 }] });
    expect(plan.parts.map((p) => [p.key, p.max, p.minPercent])).toEqual([["TH_I", 30, null], ["TH_E", 70, null], ["PR_I", 25, null], ["PR_E", 25, null]]);
    expect(await stored(twin)).toEqual(plan);
    // Opened again and sent back, it is the same table; and a refusal says which box it is about and keeps what was typed.
    expect(await saveCourseMarksAction(FORM_IDLE, formOf({ ...good, ...boxes(rowsOf(plan), [30, 70, 25, 25]) }))).toMatchObject({ ok: true });
    expect(await stored(id)).toEqual(plan);
    expect(await saveCourseMarksAction(FORM_IDLE, formOf({ ...good, part1max: "" }))).toMatchObject({ ok: false, field: "part1max", values: { part0max: "30" } });
    expect(await saveCourseMarksAction(FORM_IDLE, formOf({ ...good, planResit: "" }))).toMatchObject({ ok: false, field: "planResit" });
    expect(await saveCourseMarksAction(FORM_IDLE, formOf({ ...good, part2head: "", part3head: "" }))).toMatchObject({ ok: false, field: "head1name", message: "No part stands under the head Practical. Put a part under it, or take it away." });
    expect((await saveCourseMarksAction(FORM_IDLE, formOf({ ...good, part0max: "500", part1max: "500" }))).message).toBe("The parts of a course may make up to 1000 marks in all.");
    expect(await saveCourseMarksAction(FORM_IDLE, formOf({ courseId: id, planHow: "SCHEME" }))).toMatchObject({ ok: true });
    expect(await stored(id)).toBeNull();
    expect(await saveCourseMarksAction(FORM_IDLE, formOf({ courseId: other.c1, planHow: "SCHEME" }))).toMatchObject({ ok: false });
  });

  it("the scheme's, the programme's and the new course's boxes arrive", async () => {
    const s = await newScheme();
    const scheme = { id: s, programmeId: c.programmeId, name: "ZZ Diploma", effectiveYear: "2026", gradingTable: "A 8 60\nP 4 40\nF 0 0", ...Object.fromEntries(Object.entries(RULES).map(([k, v]) => [k, String(v)])) };
    const by = { classBy: "PERCENT", finishBy: "COURSES", percentFIRST: "60", percentPASS: "40", subjectDistinctionPercent: "75" };
    expect(await saveSchemeAction(FORM_IDLE, formOf({ ...scheme, ...by }))).toMatchObject({ ok: true });
    expect(await rulesIn(s)).toMatchObject(PERCENT);
    expect(await saveSchemeAction(FORM_IDLE, formOf({ ...scheme, ...by, subjectDistinctionPercent: "" }))).toMatchObject({ ok: true });
    expect((await rulesIn(s)).subjectDistinctionPercent).toBeUndefined();
    expect(await saveSchemeAction(FORM_IDLE, formOf({ ...scheme, classBy: "AVERAGE", finishBy: "CREDITS" }))).toMatchObject({ ok: true });
    expect(await rulesIn(s)).toMatchObject({ classBy: "AVERAGE", finishBy: "CREDITS" });
    expect(await saveCourseAction(FORM_IDLE, formOf({ schemeId: s, code: `ZZT${c.suffix}`, name: "ZZ Ticked", semester: "1", kind: "CORE", outcomes: "", noCredit: "1" }))).toMatchObject({ ok: true });
    expect(await saveProgrammeYearsAction(FORM_IDLE, formOf({ id: c.programmeId, maxYears: "2" }))).toMatchObject({ ok: false, field: "maxYears", message: "The most years cannot be fewer than the length of the programme, which is 3." });
    expect(await saveProgrammeYearsAction(FORM_IDLE, formOf({ id: c.programmeId, maxYears: "8" }))).toMatchObject({ ok: true });
    expect(await saveProgrammeYearsAction(FORM_IDLE, formOf({ id: c.programmeId, maxYears: "" }))).toMatchObject({ ok: true });
    expect((await db.programme.findUniqueOrThrow({ where: { id: c.programmeId } })).maxYears).toBeNull();
  });

  it("the office sees each course's marks and the forms; the principal reads them without a form", async () => {
    await newCourse(await newScheme(PERCENT), THREE);
    const office = await page();
    for (const words of [">Marks</th>", "Marks for each course", "As the scheme: 30 + 70", "Its own table: 30 + 95", "ZZ PR: 25, pass mark 40%", "Whole course: 125, pass mark 40%", "finished when its courses are passed", "First class from 60%", "Most years from admission to finish", "Carries no credit", "The class is worked out from"]) expect(office, words).toContain(words);
    // A scheme whose rules were never saved has no figure of the college's to show: not the 40 a reader falls back to.
    const bare = await db.scheme.create({ data: { schoolId: c.id, programmeId: c.programmeId, name: `ZZ Unsaved ${(n += 1)}`, effectiveYear: 2026 }, select: { id: true } });
    await newCourse(bare.id, planOf([["CE", IN, 33, 50], ["ESE", EX, 66, 50]]));
    const unsaved = await page();
    expect(unsaved).toContain("Whole course: 99, the scheme's pass mark, not saved yet");
    expect(unsaved).not.toContain("Whole course: 99, pass mark 40%");
    const head = await page("PRINCIPAL");
    expect(head).toContain("Its own table: 30 + 95");
    expect(head).not.toContain("Marks for each course");
    expect(head).not.toContain("<form");
  });
});

describe("shut, as it was shipped until 23 December 2026", () => {
  it("nothing is offered, what is new is refused, and an older caller's save goes through as before", async () => {
    expect((plans as unknown as { SHIPPED_OPEN: boolean }).SHIPPED_OPEN).toBe(true);
    const s = await newScheme();
    const id = await newCourse(s);
    shut.open = false;
    for (const over of [{ marksPlan: PUNE }, { copyTo: [await newCourse(s)] }, { noCredit: true }]) expect(await refusalOf(save(id, over)), JSON.stringify(over)).toMatchObject({ key: "academics.refuseMarksPlanShut", status: 422 });
    expect(await refusalOf(save(id, { creditsL: 0 }))).toMatchObject({ key: "academics.refuseNoCredits" });
    const p = await db.programme.findUniqueOrThrow({ where: { id: c.programmeId } });
    expect(await refusalOf(saveProgramme(admin, { id: p.id, departmentId: p.departmentId, code: p.code, name: p.name, level: "UG", durationYears: 3, intake: p.intake, regulator: "UGC", exitPoints: [], maxYears: 6 }))).toMatchObject({ key: "academics.refuseMarksPlanShut" });
    await save(id, { name: "ZZ As before" });
    await save(id, { marksPlan: null, copyTo: [], noCredit: false });
    const read = await academicsStructure(admin);
    for (const k of read.courses) expect(Object.keys(k)).not.toEqual(expect.arrayContaining(["marksPlan"]));
    expect(read.courses.some((k) => "noCredit" in k) || read.programmes.some((x) => "maxYears" in x)).toBe(false);
    vi.stubGlobal("React", React);
    const { default: ProgrammesPage } = await import("@/app/(app)/admin/academics/programmes/page");
    const html = renderToStaticMarkup((await ProgrammesPage({ searchParams: Promise.resolve({}) })) as React.ReactElement);
    for (const words of [">Marks</th>", "Marks for each course", "As the scheme", "Its own table", "Most years from admission", "Carries no credit", "The class is worked out from", "The programme is finished when"]) expect(html, words).not.toContain(words);
    expect(html).toContain("Practical credits");
  });
});
