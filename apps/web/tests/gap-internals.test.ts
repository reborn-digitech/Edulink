/**
 * EXAM-01 and EXAM-04 on the college's side: the tests of a course that has its own table of marks count to a part of
 * it, the sheet and the lock add up by part, and a course of college marks alone asks nothing of the examination cell.
 * And in a course's attainment, with or without a table, a student absent from a test is left out of that test's figure.
 * Tables stay shut to colleges until every page that reads them is there; these cases open them for themselves.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActiveContext } from "@/lib/session";

(globalThis as { React?: typeof React }).React = React;
const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/marks-plan", async (original) => ({ ...(await original<object>()), MARKS_PLAN_OPEN: true }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<object>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));

import { internalSheetSchema, lockTotalsSchema, marksPlanSchema, studentAcademicsSchema, type GivenBy, type MarksPlan, type PartKind } from "@edulink/contracts";
import { ToastProvider } from "@/components/ui/toast";
import { carryMarks, internalSheet, lockInternal, moderateComponent, releaseComponent, releasedMarksFor, saveComponent, saveInternalMarks } from "@/lib/academics-assessment";
import { attainmentForOffering } from "@/lib/academics-coursefile";
import { coursesOf, lockedInternalsFor } from "@/lib/exam-cell-academics";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { FORM_IDLE } from "@/lib/form-state";
import { courseVerdict, partsToSit } from "@/lib/marks-plan";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

type P = [key: string, name: string, givenBy: GivenBy, max: number, minPercent: number | null, kind: PartKind];
const planOf = (parts: P[]): MarksPlan => marksPlanSchema.parse({ parts: parts.map(([key, name, givenBy, max, minPercent, kind]) => ({ key, name, short: key, kind, head: null, givenBy, max, minPercent })), heads: [], minPercent: null, resit: "PARTS" });
const WORK = planOf([["TW", "Term work", "COLLEGE", 25, 40, "TERM_WORK"]]);
const PRACTICAL = planOf([["TW", "Term work", "COLLEGE", 25, 40, "TERM_WORK"], ["PR", "Practical paper", "EXAMINATION", 25, 40, "PRACTICAL"]]);
const TWO = planOf([["TW", "Term work", "COLLEGE", 25, 40, "TERM_WORK"], ["CP", "Class practical", "COLLEGE", 25, 40, "PRACTICAL"], ["ESE", "Written paper", "EXAMINATION", 70, 40, "WRITTEN"]]);
const PAPER = planOf([["ESE", "Written paper", "EXAMINATION", 50, 40, "WRITTEN"]]);

let c: College;
let other: College;
let deptId: string;
const people: Record<string, ActiveContext> = {};
const staff = { hod: "HOD", teacher: "FACULTY", colleague: "FACULTY", stranger: "FACULTY", admin: "ADMIN" } as const;
const setPlan = (courseId: string, plan: MarksPlan | string | null) => db.course.update({ where: { id: courseId }, data: { marksPlan: plan === null || typeof plan === "string" ? plan : JSON.stringify(plan) } });
const outcomes = JSON.stringify([{ code: "CO1", text: "ZZ explain the idea" }, { code: "CO2", text: "ZZ apply the idea" }]);
let courses = 0;

/** A course of its own with one offering, taught by the teacher and taken by the three students. */
async function fresh(plan: MarksPlan | null, on: string[] = c.students): Promise<{ courseId: string; offeringId: string }> {
  courses += 1;
  const courseId = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `ZGI${courses}${c.suffix}`.slice(0, 16), name: `ZZ Course ${courses}`, semester: 1, creditsL: 3, outcomes, marksPlan: plan ? JSON.stringify(plan) : null }, select: { id: true } })).id;
  return { courseId, offeringId: await offer(courseId, on) };
}
async function offer(courseId: string, on: string[]): Promise<string> {
  const o = await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId, facultyMembershipId: people.teacher!.membershipId }, select: { id: true } });
  await db.courseRegistration.createMany({ data: on.map((studentMembershipId) => ({ schoolId: c.id, termId: c.term, offeringId: o.id, studentMembershipId, kind: "CORE", status: "REGISTERED" })) });
  return o.id;
}
const test = (offeringId: string, name: string, weight: number, partKey?: string | null, extra: { id?: string; maxMarks?: number; coCodes?: string[] } = {}) => saveComponent(people.teacher!, offeringId, { name, kind: "UNIT_TEST", maxMarks: 20, weight, coCodes: ["CO1"], ...extra, ...(partKey === undefined ? {} : { partKey }) });
/** Marks for the three students, null for absent, countersigned by the colleague. */
async function marked(offeringId: string, componentId: string, marks: (number | null)[]): Promise<void> {
  await saveInternalMarks(people.teacher!, offeringId, { componentId, entries: marks.map((m, i) => ({ studentMembershipId: c.students[i]!, marks: m })) });
  await moderateComponent(people.colleague!, componentId);
}
const lockOf = async (offeringId: string) => {
  const l = await db.internalLock.findUniqueOrThrow({ where: { offeringId } });
  return { outOf: l.outOf, raw: l.totalsJson, totals: lockTotalsSchema.parse(JSON.parse(l.totalsJson)) };
};

async function settled(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(React.Children.toArray(node).map(settled));
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return node;
  if (typeof node.type === "function" && node.type.constructor.name === "AsyncFunction") return settled(await (node.type as (p: unknown) => Promise<React.ReactNode>)(node.props));
  return node.props.children === undefined ? node : { ...node, props: { ...node.props, children: await settled(node.props.children) } };
}
async function htmlOf(page: React.ReactNode): Promise<string> {
  return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await settled(page))));
}
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
async function offeringPage(as: keyof typeof staff, offeringId: string, tab: "file" | "marks"): Promise<string> {
  who.ctx = people[as];
  const { default: Page } = await import("@/app/(app)/faculty/offerings/[offeringId]/page");
  return htmlOf(await Page({ params: Promise.resolve({ offeringId }), searchParams: Promise.resolve({ tab }) }));
}

beforeAll(async () => {
  [c, other] = await Promise.all([makeCollege("GapInternals"), makeCollege("GapInternalsB")]);
  for (const [name, role] of Object.entries(staff)) {
    const user = await db.user.create({ data: { name: `ZZ Gap internals ${name}`, email: `zz-gap-internals-${name}-${c.stamp}@test.invalid` }, select: { id: true } });
    const member = await db.membership.create({ data: { userId: user.id, schoolId: c.id, role, status: "ACTIVE" }, select: { id: true } });
    people[name] = { ...c.ctx("ctrl"), membershipId: member.id, role: role as never, user: { ...c.ctx("ctrl").user, id: user.id, name: `ZZ Gap internals ${name}` } };
  }
  deptId = (await db.programme.findUniqueOrThrow({ where: { id: c.programmeId }, select: { departmentId: true } })).departmentId;
  const elsewhere = (await db.department.create({ data: { schoolId: c.id, code: "ZGIX", name: "ZZ Gap internals elsewhere" }, select: { id: true } })).id;
  await db.department.update({ where: { id: deptId }, data: { hodMembershipId: people.hod!.membershipId } });
  await db.departmentFaculty.createMany({ data: [["teacher", deptId], ["colleague", deptId], ["stranger", elsewhere]].map(([p, departmentId]) => ({ schoolId: c.id, membershipId: people[p!]!.membershipId!, departmentId: departmentId! })) });
}, 120_000);
afterAll(async () => {
  for (const x of [c, other]) if (x) await x.drop();
  await db.$disconnect();
}, 120_000);

describe("a student absent from a test, in the course's attainment", () => {
  let offeringId = "";
  beforeAll(async () => {
    offeringId = (await fresh(null)).offeringId;
    const [t1, t2, t3] = [await test(offeringId, "ZZ Test 1", 10), await test(offeringId, "ZZ Test 2", 10), await test(offeringId, "ZZ Test 3", 10, undefined, { coCodes: ["CO2"] })];
    // The first has 14 of 20 and was absent once; the second was absent from both; the third has 10 and 10.
    await marked(offeringId, t1.id, [14, null, 10]);
    await marked(offeringId, t2.id, [null, null, 10]);
    await marked(offeringId, t3.id, [null, null, null]);
  }, 60_000);

  it("14 of 20 and absent from the other is 70 %, over the target, and one absent from both is not counted", async () => {
    const a = await attainmentForOffering(offeringId);
    expect(a.cos[0]).toMatchObject({ code: "CO1", assessed: 2, reached: 1, direct: 1, level: 1 });
  });

  it("an outcome whose only test nobody sat has no level, and not nought", async () => {
    const a = await attainmentForOffering(offeringId);
    expect(a.cos[1]).toMatchObject({ code: "CO2", assessed: 0, reached: 0, direct: null, level: null });
    for (const as of ["teacher", "hod"] as const) {
      const text = textOf(await offeringPage(as, offeringId, "file"));
      expect(text).toContain("CO1 1 of 2 1");
      expect(text).toContain("CO2 Not assessed —");
      expect(text).toContain("A student absent from a test is left out of that test's figure");
    }
  });

  it("the internal mark still counts the absence as nought", async () => {
    const sheet = await internalSheet(people.teacher!, offeringId);
    expect(sheet.students.map((s) => s.total).sort()).toEqual([0, 10, 7].sort());
    await lockInternal(people.hod!, offeringId);
    const l = await lockOf(offeringId);
    expect(l.outOf).toBe(30);
    // A course without a table is locked as before, to the letter.
    expect(l.raw).toBe(JSON.stringify([c.students[0], c.students[1], c.students[2]].map((studentMembershipId, i) => ({ studentMembershipId, totalHundredths: [700, 0, 1000][i] }))));
    expect(sheet).not.toHaveProperty("parts");
    expect(sheet.components[0]).not.toHaveProperty("partKey");
  });
});

describe("the final examination in the attainment, out of the course's own maximum", () => {
  const share = { finalPercent: 70, targetPercent: 60, level3: 70, level2: 60, level1: 50, surveyPercent: 20 };
  let rules = "";
  beforeAll(async () => {
    rules = (await db.scheme.findUniqueOrThrow({ where: { id: c.schemeId }, select: { passingRules: true } })).passingRules;
    await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: JSON.stringify({ ...JSON.parse(rules), attainment: share }) } });
  });
  afterAll(async () => void (await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: rules } })));

  it("13 of the practical's 25 is 52 %, under the target; read with the scheme's 30 inside it was 13 of 20", async () => {
    const { courseId, offeringId } = await fresh(PRACTICAL);
    const session = await db.examSession.create({ data: { schoolId: c.id, name: `ZZ Final ${c.stamp}`, kind: "REGULAR", termId: c.term, status: "PUBLISHED" }, select: { id: true } });
    await db.resultRun.create({ data: { schoolId: c.id, sessionId: session.id, number: 1, status: "PUBLISHED", publishedAt: new Date(), computedByUserId: c.user.ctrl!, courses: { create: c.students.map((studentMembershipId, i) => ({ schoolId: c.id, studentMembershipId, courseId, creditsTenths: 30, internalMilli: 20_000, externalMilli: [13_000, 15_000, 13_000][i]!, totalMilli: 33_000, maxMilli: 50_000, grade: "B", pointsTenths: 70, status: "PASS", kind: "REGULAR" })) } } });
    const a = await attainmentForOffering(offeringId);
    expect(a.cos[0]).toMatchObject({ finalAssessed: 3, finalReached: 1 });
    expect(a.basis).toBe("BOTH");
  });

  it("a course of college marks alone waits for no examination: its level is its tests'", async () => {
    const { offeringId } = await fresh(WORK);
    await marked(offeringId, (await test(offeringId, "ZZ Journal", 25, undefined, { maxMarks: 25 })).id, [18, 18, 18]);
    const a = await attainmentForOffering(offeringId);
    expect(a).toMatchObject({ basis: "INTERNAL", noFinal: true });
    expect(a.cos[0]).toMatchObject({ direct: 3, final: null, level: 3 });
    const text = textOf(await offeringPage("teacher", offeringId, "file"));
    expect(text).toContain("This course has no final examination.");
    expect(text).not.toContain("chosen not to count");
  });
});

describe("a test counts to a part of the course's table", () => {
  it("with one college part there is nothing to choose: the sheet is out of its 25 and 18 of 25 is 72 %, a pass, with nothing for the examination cell", async () => {
    const { courseId, offeringId } = await fresh(WORK);
    expect((await internalSheet(people.teacher!, offeringId)).internalMax).toBe(25);
    expect(await refusalOf(test(offeringId, "ZZ Too much", 26))).toMatchObject({ key: "academics.refuseWeightsOverPart", vars: { part: "Term work", max: 25, total: 26 } });
    const journal = await test(offeringId, "ZZ Journal", 25, undefined, { maxMarks: 25 });
    expect((await db.internalComponent.findUniqueOrThrow({ where: { id: journal.id } })).partKey).toBeNull();
    await marked(offeringId, journal.id, [18, 9.5, null]);
    const sheet = internalSheetSchema.parse(await internalSheet(people.hod!, offeringId));
    expect(sheet.parts).toEqual([{ key: "TW", name: "Term work", short: "TW", kind: "TERM_WORK", max: 25, placed: 25 }]);
    expect(sheet.components[0]!.partKey).toBe("TW");
    expect(await lockInternal(people.hod!, offeringId)).toEqual({ changed: true });
    expect(await lockOf(offeringId)).toMatchObject({ outOf: 25, totals: [{ totalHundredths: 1800, parts: { TW: 1800 } }, { totalHundredths: 950, parts: { TW: 950 } }, { totalHundredths: 0, parts: { TW: 0 } }] });
    const course = (await coursesOf(c.id, [courseId])).get(courseId)!;
    const lock = (await lockedInternalsFor(c.id, [courseId])).get(`${c.students[0]}|${courseId}`)!;
    expect(partsToSit(course.plan!, {})).toEqual([]);
    expect(courseVerdict(course, { row: null, lock })).toMatchObject({ totalMilli: 18_000, maxMilli: 25_000, passed: true, absent: false });
  });

  it("with two, the part is asked for and named; a key that is not in the table, or is the examination's, is refused", async () => {
    const { offeringId } = await fresh(TWO);
    expect(await refusalOf(test(offeringId, "ZZ Journal", 10))).toMatchObject({ key: "academics.refusePartNeeded", vars: { parts: "Term work, Class practical" } });
    for (const key of ["ZZZ", "ESE"]) expect(await refusalOf(test(offeringId, "ZZ Journal", 10, key))).toMatchObject({ key: "academics.refuseUnknownPart" });
    await test(offeringId, "ZZ Journal", 20, "TW");
    // The part's own 25 is the limit, not the 50 of both.
    expect(await refusalOf(test(offeringId, "ZZ Quiz", 6, "TW"))).toMatchObject({ key: "academics.refuseWeightsOverPart", vars: { part: "Term work", max: 25, total: 26 } });
    await test(offeringId, "ZZ Quiz", 6, "CP");
    expect((await internalSheet(people.teacher!, offeringId)).parts!.map((p) => [p.key, p.placed, p.max])).toEqual([["TW", 20, 25], ["CP", 6, 25]]);
    // A course without a table has no part to name.
    const plain = await fresh(null);
    expect(await refusalOf(test(plain.offeringId, "ZZ Journal", 10, "TW"))).toMatchObject({ key: "academics.refuseUnknownPart" });
    await test(plain.offeringId, "ZZ Journal", 10, null);
  });

  it("a course marked in the examination alone takes no test and no lock", async () => {
    const { offeringId } = await fresh(PAPER);
    expect(await refusalOf(test(offeringId, "ZZ Journal", 10))).toMatchObject({ key: "academics.refuseNoCollegePart" });
    expect(await refusalOf(lockInternal(people.hod!, offeringId))).toMatchObject({ key: "academics.refuseNoCollegePart" });
    const sheet = await internalSheet(people.hod!, offeringId);
    expect(sheet).toMatchObject({ internalMax: 0, parts: [], canEnter: false, canLock: false });
    const text = textOf(await offeringPage("hod", offeringId, "marks"));
    expect(text).toContain("All the marks of this course are given in the examination");
    expect(text).not.toContain("Lock the internal marks");
    // Nothing there asks for a test.
    expect(text).not.toMatch(/No parts yet|Add the unit tests|weights add to/);
  });

  it("another course's teacher, another department and a student are refused, and another college's course is not found", async () => {
    const { offeringId } = await fresh(TWO);
    const input = { name: "ZZ Journal", kind: "UNIT_TEST", maxMarks: 20, weight: 10, coCodes: [], partKey: "TW" };
    expect(await refusalOf(saveComponent(people.colleague!, offeringId, input))).toMatchObject({ key: "academics.refuseNotYours" });
    expect(await refusalOf(saveComponent(people.stranger!, offeringId, input))).toMatchObject({ key: "academics.refuseNotYours" });
    expect(await refusalOf(internalSheet(people.stranger!, offeringId))).toMatchObject({ key: "academics.refuseNotYours" });
    await expect(saveComponent(c.ctx("s1"), offeringId, input)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(internalSheet(c.ctx("s1"), offeringId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveComponent(people.admin!, offeringId, input)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await refusalOf(saveComponent(people.teacher!, other.o1, input))).toMatchObject({ key: "access.entryNotFound" });
    expect(await refusalOf(internalSheet(people.hod!, other.o1))).toMatchObject({ key: "access.entryNotFound" });
    expect(await refusalOf(lockInternal(people.hod!, other.o1))).toMatchObject({ key: "access.entryNotFound" });
  });
});

describe("the lock of a course with two college parts", () => {
  let offeringId = "";
  let courseId = "";
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    ({ courseId, offeringId } = await fresh(TWO));
    ids.a = (await test(offeringId, "ZZ Journal", 7, "TW", { maxMarks: 30 })).id;
    ids.b = (await test(offeringId, "ZZ Quiz", 18, "TW", { maxMarks: 20 })).id;
    ids.p = (await test(offeringId, "ZZ Bench work", 15, "CP", { maxMarks: 20 })).id;
    await marked(offeringId, ids.a!, [10, 30, null]);
    await marked(offeringId, ids.b!, [17, 20, null]);
    await marked(offeringId, ids.p!, [13, 20, null]);
  }, 60_000);

  it("is refused while a part is not full, naming it", async () => {
    expect(await refusalOf(lockInternal(people.hod!, offeringId))).toMatchObject({ key: "academics.refusePartNotFull", status: 409, vars: { part: "Class practical", placed: 15, max: 25 } });
    ids.q = (await test(offeringId, "ZZ Viva", 10, "CP", { maxMarks: 30 })).id;
    await marked(offeringId, ids.q!, [10, 30, null]);
  });

  it("is refused while a test stands in no part of the table, naming the test; the teacher places it, released or not, and its countersign stands", async () => {
    await releaseComponent(people.hod!, ids.q!);
    await db.internalComponent.update({ where: { id: ids.q }, data: { partKey: null } });
    const before = await db.internalComponent.findUniqueOrThrow({ where: { id: ids.q } });
    expect((await internalSheet(people.hod!, offeringId)).components.find((k) => k.id === ids.q)!.partKey).toBeNull();
    expect(await refusalOf(lockInternal(people.hod!, offeringId))).toMatchObject({ key: "academics.refuseNotPlaced", status: 409, vars: { tests: "ZZ Viva" } });
    const { saveComponentAction } = await import("@/app/(app)/faculty/actions");
    const html = await offeringPage("teacher", offeringId, "marks");
    expect(textOf(html)).toContain("Not placed yet");
    const form = new FormData();
    for (const [k, v] of Object.entries({ offeringId, id: ids.q!, name: "ZZ Viva", kind: "UNIT_TEST", maxMarks: "30", weight: "10", coCodes: "CO1", partKey: "" })) form.set(k, v);
    who.ctx = people.teacher;
    expect(await saveComponentAction(FORM_IDLE, form)).toMatchObject({ ok: false, field: "partKey", message: "Say what it counts towards: Term work, Class practical." });
    form.set("partKey", "CP");
    expect(await saveComponentAction(FORM_IDLE, form)).toMatchObject({ ok: true });
    const after = await db.internalComponent.findUniqueOrThrow({ where: { id: ids.q } });
    expect(after).toMatchObject({ partKey: "CP", moderatedAt: before.moderatedAt, releasedAt: before.releasedAt });
    // Placed and released, it moves no more, though the other part had room.
    await db.internalComponent.update({ where: { id: ids.b }, data: { weight: 8 } });
    expect(await refusalOf(test(offeringId, "ZZ Viva", 10, "TW", { id: ids.q, maxMarks: 30 }))).toMatchObject({ key: "academics.refuseReleased" });
    await db.internalComponent.update({ where: { id: ids.b }, data: { weight: 18 } });
  });

  it("a test moved to another part before its release is countersigned again; a save that names no part leaves it where it is", async () => {
    const at = async (id: string) => db.internalComponent.findUniqueOrThrow({ where: { id }, select: { partKey: true, moderatedAt: true } });
    await test(offeringId, "ZZ Quiz", 17, undefined, { id: ids.b, maxMarks: 20 });
    expect(await at(ids.b!)).toEqual({ partKey: "TW", moderatedAt: null });
    await test(offeringId, "ZZ Quiz", 18, undefined, { id: ids.b, maxMarks: 20 });
    await moderateComponent(people.colleague!, ids.b!);
  });

  it("a test whose part the office has since taken out of the table is not placed", async () => {
    await db.internalComponent.update({ where: { id: ids.b }, data: { partKey: "GONE" } });
    expect(await refusalOf(lockInternal(people.hod!, offeringId))).toMatchObject({ key: "academics.refuseNotPlaced", vars: { tests: "ZZ Quiz" } });
    await db.internalComponent.update({ where: { id: ids.b }, data: { partKey: "TW" } });
  });

  it("the teacher's and the head's page show each part's share and every student's figure by part", async () => {
    // 10 of 30 at 7 is 2.33, 17 of 20 at 18 is 15.30: 17.63. 13 of 20 at 15 is 9.75, 10 of 30 at 10 is 3.33: 13.08.
    const sheet = internalSheetSchema.parse(await internalSheet(people.hod!, offeringId));
    const s1 = sheet.students.find((s) => s.studentMembershipId === c.students[0])!;
    expect(s1).toMatchObject({ parts: { TW: 17.63, CP: 13.08 }, total: 30.71 });
    for (const as of ["teacher", "hod"] as const) {
      const text = textOf(await offeringPage(as, offeringId, "marks"));
      expect(text).toContain("Term work 25 of 25 placed");
      expect(text).toContain("Class practical 25 of 25 placed");
      expect(text).toContain("17.63 13.08 30.71");
    }
  });

  it("keeps each student's figure by part, and the sum is the parts' sum", async () => {
    await lockInternal(people.hod!, offeringId);
    const l = await lockOf(offeringId);
    expect(l.outOf).toBe(50);
    expect(l.totals).toEqual([
      { studentMembershipId: c.students[0], totalHundredths: 3071, parts: { TW: 1763, CP: 1308 } },
      { studentMembershipId: c.students[1], totalHundredths: 5000, parts: { TW: 2500, CP: 2500 } },
      { studentMembershipId: c.students[2], totalHundredths: 0, parts: { TW: 0, CP: 0 } },
    ]);
    expect((await lockedInternalsFor(c.id, [courseId])).get(`${c.students[0]}|${courseId}`)).toMatchObject({ milli: 30_710, outOf: 50, parts: { TW: 17_630, CP: 13_080 } });
    // Locked: nothing is placed or moved any more.
    expect(await refusalOf(test(offeringId, "ZZ Journal", 7, "CP", { id: ids.a, maxMarks: 30 }))).toMatchObject({ key: "academics.refuseLocked" });
  });

  it("a student sees which part each released test counts to", async () => {
    const mine = await releasedMarksFor(c.students[0]!, c.term);
    expect(mine.find((m) => m.offeringId === offeringId)!.components).toEqual([{ name: "ZZ Viva", kind: "UNIT_TEST", maxMarks: 30, weight: 10, marks: 10, part: "Class practical" }]);
    expect(studentAcademicsSchema.shape.marks.parse(mine)[0]!.components[0]).toHaveProperty("part");
    who.ctx = c.ctx("s1");
    const { default: Page } = await import("@/app/(app)/student/academics/page");
    expect(textOf(await htmlOf(await Page({ searchParams: Promise.resolve({}) })))).toContain("ZZ Viva · Unit test · counts towards Class practical");
  });
});

describe("the lock and the office's table at one moment", () => {
  it("a table saved while the head presses Lock is seen: the lock is refused and nothing is frozen on the old one", async () => {
    const { courseId, offeringId } = await fresh(WORK);
    await marked(offeringId, (await test(offeringId, "ZZ Journal", 25, undefined, { maxMarks: 25 })).id, [18, 18, 18]);
    let pressed: Promise<unknown> = Promise.resolve();
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Course" WHERE "id" = ${courseId} FOR UPDATE`;
      pressed = refusalOf(lockInternal(people.hod!, offeringId));
      await new Promise((r) => setTimeout(r, 1_500));
      await tx.course.update({ where: { id: courseId }, data: { marksPlan: JSON.stringify(PRACTICAL) } });
    }, { timeout: 15_000 });
    expect(await pressed).toMatchObject({ key: "academics.refuseTableChanged", status: 409 });
    expect(await db.internalLock.findUnique({ where: { offeringId } })).toBeNull();
    // Pressed again, it is locked on the table as it stands now.
    await lockInternal(people.hod!, offeringId);
    expect((await lockOf(offeringId)).totals[0]).toMatchObject({ parts: { TW: 1800 } });
  }, 30_000);

  it("a test saved while the head's lock is being written waits for it and is refused", async () => {
    const { offeringId } = await fresh(WORK);
    const journal = await test(offeringId, "ZZ Journal", 25, undefined, { maxMarks: 25 });
    let pressed: Promise<unknown> = Promise.resolve();
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "CourseOffering" WHERE "id" = ${offeringId} FOR UPDATE`;
      pressed = refusalOf(test(offeringId, "ZZ Journal", 20, undefined, { id: journal.id, maxMarks: 25 }));
      await new Promise((r) => setTimeout(r, 1_500));
      await tx.internalLock.create({ data: { schoolId: c.id, offeringId, termId: c.term, outOf: 25, totalsJson: "[]", lockedByUserId: people.hod!.user.id } });
    }, { timeout: 15_000 });
    expect(await pressed).toMatchObject({ key: "academics.refuseLocked", status: 409 });
    expect((await db.internalComponent.findUniqueOrThrow({ where: { id: journal.id } })).weight).toBe(25);
  }, 30_000);

  it("two tests added at once cannot overfill a part", async () => {
    const { offeringId } = await fresh(TWO);
    const told = await Promise.all(["ZZ One", "ZZ Two"].map((name) => test(offeringId, name, 20, "TW").then(() => null, (e: { key?: string }) => e.key)));
    expect(told.filter((x) => x === null)).toHaveLength(1);
    expect(told).toContain("academics.refuseWeightsOverPart");
  }, 30_000);

  it("a lock made before the course had its table counts as the table's one college part", async () => {
    const { courseId, offeringId } = await fresh(null);
    await marked(offeringId, (await test(offeringId, "ZZ Journal", 30)).id, [12, 20, null]);
    await lockInternal(people.hod!, offeringId);
    const { raw } = await lockOf(offeringId);
    await setPlan(courseId, planOf([["TW", "Term work", "COLLEGE", 30, 40, "TERM_WORK"]]));
    expect((await lockOf(offeringId)).raw).toBe(raw);
    expect(await internalSheet(people.hod!, offeringId)).toMatchObject({ internalMax: 30, parts: [{ key: "TW", placed: 30 }], canLock: false });
    const course = (await coursesOf(c.id, [courseId])).get(courseId)!;
    const lock = (await lockedInternalsFor(c.id, [courseId])).get(`${c.students[0]}|${courseId}`)!;
    expect(courseVerdict(course, { row: null, lock })).toMatchObject({ totalMilli: 18_000, maxMilli: 30_000, passed: true });
  });

  it("a stored table that cannot be read locks nothing", async () => {
    const { courseId, offeringId } = await fresh(WORK);
    await marked(offeringId, (await test(offeringId, "ZZ Journal", 25, undefined, { maxMarks: 25 })).id, [18, 18, 18]);
    await setPlan(courseId, `{"parts":[]}`);
    expect(await refusalOf(lockInternal(people.hod!, offeringId))).toMatchObject({ key: "academics.refuseRulesUnsaved" });
  });
});

describe("a student moved to another division, in a course with a table", () => {
  it("the mark goes to the same test of the same part, and stays behind where the test counts to another part", async () => {
    const s = c.students[0]!;
    const { courseId, offeringId: from } = await fresh(TWO, [s]);
    const to = await offer(courseId, [s]);
    for (const [name, a, b] of [["ZZ Journal", "TW", "TW"], ["ZZ Bench", "CP", "TW"]] as const) {
      const k = await test(from, name, 10, a);
      await test(to, name, 10, b);
      await saveInternalMarks(people.teacher!, from, { componentId: k.id, entries: [{ studentMembershipId: s, marks: 14 }] });
    }
    const left = await db.$transaction((tx) => carryMarks(tx as never, c.id, s, [to]));
    expect(left.map((l) => l.test)).toEqual(["ZZ Bench"]);
    expect((await internalSheet(people.teacher!, to)).students[0]).toMatchObject({ parts: { TW: 7, CP: 0 }, total: 7 });
  });
});

describe("a course without a table looks as it did", () => {
  let offeringId = "";
  beforeEach(async () => void (offeringId ||= (await fresh(null)).offeringId));
  it("its page asks for no part and shows none", async () => {
    await marked(offeringId, (await test(offeringId, "ZZ Journal", 30)).id, [14, 12, null]);
    const html = await offeringPage("teacher", offeringId, "marks");
    expect(html).not.toContain('name="partKey"');
    expect(textOf(html)).not.toMatch(/placed|counts towards/i);
    expect(await refusalOf(test(offeringId, "ZZ Quiz", 1))).toMatchObject({ key: "academics.refuseWeightsOver", vars: { max: 30 } });
  });
});
