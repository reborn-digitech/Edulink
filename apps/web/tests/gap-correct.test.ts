/**
 * ACAD-02: a mark typed wrong is put right after the test is released or the course locked. One person asks, another
 * agrees; both marks are kept, the locked total is worked out again, and a result that is out waits for a corrected run.
 *
 * Scratch ZZ colleges of this suite's own ("ZZ Gap correct …"), removed afterwards. The day is fixed by hand.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActiveContext } from "@/lib/session";

(globalThis as { React?: typeof React }).React = React;
const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/marks-plan", async (original) => ({ ...(await original<object>()), MARKS_PLAN_OPEN: true }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/session", async (original) => ({ ...(await original<object>()), getSession: async () => who.ctx }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<object>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));

import { examMarksImportResultSchema, internalCorrectionsSchema, marksPlanSchema, studentAcademicsSchema, type InternalCorrection } from "@edulink/contracts";
import { ToastProvider } from "@/components/ui/toast";
import { askCorrectionAction, decideCorrectionAction } from "@/app/(app)/faculty/correction-actions";
import { lockInternal, moderateComponent, releaseComponent, releasedMarksFor, saveComponent, saveInternalMarks } from "@/lib/academics-assessment";
import { studentAcademics } from "@/lib/academics-homes";
import { saveSeat } from "@/lib/academics";
import { correctMark, decideGrace, importMarks, importReport, proposeGrace, publishNeedsPrincipal, publishRun, runResults } from "@/lib/exam-cell-marks";
import { holdResult, releaseResult } from "@/lib/exam-withheld";
import { FORM_IDLE } from "@/lib/form-state";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { principalCollege } from "@/lib/college-principal";
import { agreesTo, askInternalCorrection, decideInternalCorrection, internalCorrections, withdrawInternalCorrection } from "@/lib/internal-corrections";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

const made: College[] = [];
const on = (day: string) => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T06:00:00Z`) });
const later = () => vi.setSystemTime(Date.now() + 60_000);
/** The database's own clock, which stamps marks, runs and locks, does not stand still with ours. */
async function compute(ctx: ActiveContext, sessionId: string, reason?: string): Promise<string> {
  await db.examMark.updateMany({ where: { sessionId }, data: { createdAt: new Date(), updatedAt: new Date() } });
  const run = await runResults(ctx, sessionId, reason);
  await db.resultRun.update({ where: { id: run.id! }, data: { computedAt: new Date() } });
  later();
  return run.id!;
}

const STAFF = { hod: "HOD", teacher: "FACULTY", colleague: "FACULTY", otherHod: "HOD", office: "ADMIN" } as const;
type Staff = keyof typeof STAFF;
type Mine = College & { p: Record<Staff, ActiveContext>; dept: string };
async function college(tag: string, students = 3): Promise<Mine> {
  // The fixture names its people by the clock, which stands still here: another year for each college, or two could share an address.
  const now = Date.now();
  vi.setSystemTime(now + made.length * 400 * 86_400_000);
  const c = await makeCollege(`Correct${tag}`, { students });
  made.push(c);
  vi.setSystemTime(now);
  await db.school.update({ where: { id: c.id }, data: { name: `ZZ Gap correct ${tag} ${c.stamp}` } });
  await db.internalLock.deleteMany({ where: { schoolId: c.id } });
  const p = {} as Record<Staff, ActiveContext>;
  for (const [name, role] of Object.entries(STAFF) as [Staff, string][]) {
    const user = await db.user.create({ data: { name: `ZZ Correct ${name}`, email: `zz-gap-correct-${name.toLowerCase()}-${c.stamp}@test.invalid` }, select: { id: true } });
    const member = await db.membership.create({ data: { userId: user.id, schoolId: c.id, role, status: "ACTIVE" }, select: { id: true } });
    p[name] = { ...c.ctx("ctrl"), membershipId: member.id, role: role as never, user: { ...c.ctx("ctrl").user, id: user.id, name: `ZZ Correct ${name}` } };
  }
  const dept = (await db.programme.findUniqueOrThrow({ where: { id: c.programmeId }, select: { departmentId: true } })).departmentId;
  await db.department.update({ where: { id: dept }, data: { hodMembershipId: p.hod.membershipId } });
  await db.department.create({ data: { schoolId: c.id, code: `ZCO${c.suffix}`, name: "ZZ Other department", hodMembershipId: p.otherHod.membershipId } });
  for (const role of ["teacher", "colleague"] as const) await db.departmentFaculty.create({ data: { schoolId: c.id, membershipId: p[role].membershipId!, departmentId: dept } });
  for (const offeringId of [c.o1, c.o2]) {
    await db.courseOffering.update({ where: { id: offeringId }, data: { facultyMembershipId: p.teacher.membershipId } });
    for (const s of c.students) await register(c, offeringId, s);
  }
  return { ...c, p, dept };
}
const register = (c: College, offeringId: string, studentMembershipId: string) => db.courseRegistration.create({ data: { schoolId: c.id, termId: c.term, offeringId, studentMembershipId, kind: "CORE", status: "REGISTERED" } });
/** Two tests, ten marks of ten and twenty of thirty, typed and countersigned. */
async function tests(c: Mine, offeringId: string, first: (number | null)[], second: (number | null)[], parts: [string?, string?] = []): Promise<[string, string]> {
  const ids: string[] = [];
  for (const [i, [name, maxMarks, weight, marks]] of ([["Test 1", 10, 10, first], ["Test 2", 30, 20, second]] as const).entries()) {
    const { id } = await saveComponent(c.p.teacher, offeringId, { name, kind: "UNIT_TEST", maxMarks, weight, coCodes: [], ...(parts[i] ? { partKey: parts[i] } : {}) } as never);
    await saveInternalMarks(c.p.teacher, offeringId, { componentId: id, entries: marks.map((m, n) => ({ studentMembershipId: c.students[n]!, marks: m })) });
    await moderateComponent(c.p.colleague, id);
    ids.push(id);
  }
  return ids as [string, string];
}
async function lock(c: Mine, offeringId: string): Promise<void> {
  await lockInternal(c.p.hod, offeringId);
  await db.internalLock.update({ where: { offeringId }, data: { lockedAt: new Date() } });
  later();
}
const totalOf = async (offeringId: string, student: string) => (JSON.parse((await db.internalLock.findUniqueOrThrow({ where: { offeringId } })).totalsJson) as { studentMembershipId: string; totalHundredths: number; parts?: Record<string, number> }[]).find((x) => x.studentMembershipId === student);
const markOf = (componentId: string, studentMembershipId: string) => db.internalMark.findUnique({ where: { componentId_studentMembershipId: { componentId, studentMembershipId } } });
const list = async (ctx: ActiveContext, offeringId?: string) => internalCorrectionsSchema.parse(await internalCorrections(ctx, { offeringId }));
const told = async (c: College, userId: string, key?: string) => (await db.notification.findMany({ where: { schoolId: c.id, userId, ...(key ? { titleKey: key } : { titleKey: { startsWith: "academics.notify" } }) }, orderBy: { createdAt: "asc" }, select: { titleKey: true, title: true, body: true, url: true } }));
const REASON = "ZZ the answer book says 21";
const ask = (ctx: ActiveContext, componentId: string, studentMembershipId: string, marks: number | null, reason = REASON) => askInternalCorrection(ctx, { componentId, studentMembershipId, marks, reason });
const agree = (ctx: ActiveContext, id: string) => decideInternalCorrection(ctx, id, { approve: true });
const verdict = async (sessionId: string, courseId: string, studentMembershipId: string) => db.courseResult.findFirst({ where: { courseId, studentMembershipId, run: { sessionId, status: "PUBLISHED" } }, select: { internalMilli: true, externalMilli: true, status: true } });

async function settled(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(React.Children.toArray(node).map(settled));
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return node;
  if (typeof node.type === "function" && node.type.constructor.name === "AsyncFunction") return settled(await (node.type as (p: unknown) => Promise<React.ReactNode>)(node.props));
  return node.props.children === undefined ? node : { ...node, props: { ...node.props, children: await settled(node.props.children) } };
}
async function drawn(as: ActiveContext, view: () => Promise<React.ReactNode>): Promise<string> {
  who.ctx = as;
  const html = renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await settled(await view()))));
  return html.replace(/<option[^>]*>/g, " ").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");
}
const none = Promise.resolve({});
const offeringPage = (as: ActiveContext, offeringId: string) => drawn(as, async () => (await import("@/app/(app)/faculty/offerings/[offeringId]/page")).default({ params: Promise.resolve({ offeringId }), searchParams: Promise.resolve({ tab: "marks" }) }));
const hodPage = (as: ActiveContext) => drawn(as, async () => (await import("@/app/(app)/hod/page")).default({ searchParams: none }));
const cellPage = (as: ActiveContext) => drawn(as, async () => (await import("@/app/(app)/exam-cell/page")).default({ searchParams: none }));
const studentPage = (as: ActiveContext) => drawn(as, async () => (await import("@/app/(app)/student/academics/page")).default({ searchParams: none }));

afterAll(async () => {
  vi.useRealTimers();
  for (const c of made) {
    // Their address does not begin as the fixture's does, but carries its stamp, by which it removes them.
    await c.drop();
  }
  await db.$disconnect();
}, 120_000);

describe("before any result", () => {
  let c: Mine;
  let one = "";
  let two = "";
  beforeAll(async () => {
    on("2026-10-05");
    c = await college("Main", 4);
    // s4 joins later: not on the class yet.
    await db.courseRegistration.deleteMany({ where: { schoolId: c.id, studentMembershipId: c.students[3]! } });
    [one, two] = await tests(c, c.o1, [8, 5, null], [12, 20, 15]);
    await releaseComponent(c.p.hod, two);
    await db.internalComponent.update({ where: { id: two }, data: { releasedAt: new Date() } });
    later();
  }, 60_000);

  it("an open test is changed on the sheet; a released one by a correction, asked by its teacher or head alone", async () => {
    const [s1] = c.students;
    expect(await refusalOf(ask(c.p.teacher, one, s1!, 9))).toMatchObject({ key: "academics.refuseCorrectionOpen", status: 409 });
    expect(await refusalOf(ask(c.p.colleague, two, s1!, 21))).toMatchObject({ key: "academics.refuseNotYours" });
    expect(await refusalOf(ask(c.p.otherHod, two, s1!, 21))).toMatchObject({ key: expect.stringMatching(/^academics\.refuse/) });
    expect(await refusalOf(ask(c.p.teacher, two, s1!, 31))).toMatchObject({ key: "academics.refuseOverMax", vars: { max: 30 } });
    expect(await refusalOf(ask(c.p.teacher, two, s1!, 12))).toMatchObject({ key: "academics.refuseCorrectionSame" });
    expect(await refusalOf(ask(c.p.teacher, two, c.students[3]!, 12))).toMatchObject({ key: "academics.refuseNotRegistered" });
    expect(await db.internalCorrection.count({ where: { schoolId: c.id } })).toBe(0);
  });

  it("the lock names whose mark is missing, in which test", async () => {
    await register(c, c.o1, c.students[3]!);
    expect(await refusalOf(lockInternal(c.p.hod, c.o1))).toMatchObject({ key: "academics.refuseLockMissing", status: 409, vars: { names: "ZZ TACEC s4 (Test 1, Test 2)" } });
    // Away again until after the lock, which is the other late student's case.
    await db.courseRegistration.deleteMany({ where: { schoolId: c.id, studentMembershipId: c.students[3]! } });
    await lock(c, c.o1);
    expect((await totalOf(c.o1, c.students[0]!))?.totalHundredths).toBe(1600);
  });

  it("12 typed for 21: asked by the teacher, agreed to by the head, both marks kept and the total worked out again", async () => {
    const [s1, s2] = c.students;
    const lockedAt = (await db.internalLock.findUniqueOrThrow({ where: { offeringId: c.o1 } })).lockedAt;
    const [first, again] = await Promise.all([ask(c.p.teacher, two, s1!, 21), ask(c.p.teacher, two, s1!, 21)]);
    expect(again.id).toBe(first.id);
    expect(await refusalOf(ask(c.p.teacher, two, s1!, 20))).toMatchObject({ key: "academics.refuseCorrectionWaiting" });
    // Nothing moves until somebody else agrees.
    expect((await markOf(two, s1!))?.marksTenths).toBe(120);
    expect(await told(c, c.p.hod.user.id)).toEqual([{ titleKey: "academics.notifyCorrectionAsked", title: expect.any(String), body: `ZZ TACEC s1, ZCA${c.suffix}, Test 2. Mark now: 12. Asked for: 21.`, url: `/faculty/offerings/${c.o1}?tab=marks` }]);
    expect((await list(c.p.hod)).items).toMatchObject([{ id: first.id, from: 12, to: 21, waitsFor: "HOD", canDecide: true, canWithdraw: false, reason: REASON }]);
    expect((await list(c.p.teacher)).items).toMatchObject([{ id: first.id, canDecide: false, canWithdraw: true }]);
    expect((await list(c.ctx("ctrl"))).items).toEqual([]);
    expect(await list(c.p.colleague, c.o1)).toEqual({ items: [], ask: null });
    expect(await refusalOf(agree(c.ctx("ctrl"), first.id))).toMatchObject({ key: "academics.refuseCorrectionHead" });
    expect(await refusalOf(agree(c.p.otherHod, first.id))).toMatchObject({ key: expect.stringMatching(/^academics\.refuse/) });
    expect(await hodPage(c.p.hod)).toContain(`ZZ TACEC s1, ZCA${c.suffix}, Test 2: from 12 to 21, out of 30`);

    later();
    const both = await Promise.allSettled([agree(c.p.hod, first.id), agree(c.p.hod, first.id)]);
    expect(both.filter((x) => x.status === "fulfilled" && x.value.changed)).toHaveLength(1);
    expect(await agree(c.p.hod, first.id)).toEqual({ changed: false });
    expect(await db.internalCorrection.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({ status: "AGREED", fromTenths: 120, toTenths: 210, askedByUserId: c.p.teacher.user.id, decidedByUserId: c.p.hod.user.id, reason: REASON });
    expect(await markOf(two, s1!)).toMatchObject({ marksTenths: 210, enteredByUserId: c.p.teacher.user.id, moderatedByUserId: c.p.hod.user.id });
    expect((await totalOf(c.o1, s1!))?.totalHundredths).toBe(2200);
    expect((await totalOf(c.o1, s2!))?.totalHundredths).toBe(1833);
    expect((await db.internalLock.findUniqueOrThrow({ where: { offeringId: c.o1 } })).lockedAt).toEqual(lockedAt);
    // The student is told once, and reads the mark before it on their own page.
    expect(await told(c, c.user.s1!, "academics.notifyMarkCorrected")).toMatchObject([{ body: "Test 2: 21 out of 30. Before: 12.", url: "/student/academics" }]);
    const mine = studentAcademicsSchema.parse(await studentAcademics(c.ctx("s1")));
    expect(mine.marks[0]!.components).toMatchObject([{ name: "Test 2", marks: 21, corrected: { from: 12 } }]);
    expect(await studentPage(c.ctx("s1"))).toContain("Corrected on 05/10/2026; before that: 12");
    expect(await studentPage(c.ctx("s2"))).not.toContain("Corrected on");
    const trail = await db.auditLog.findMany({ where: { schoolId: c.id, targetId: first.id }, orderBy: { createdAt: "asc" }, select: { action: true, meta: true } });
    expect(trail.map((a) => a.action)).toEqual(["academics.internal.correctAsk", "academics.internal.correctAgree"]);
    expect(JSON.stringify(trail)).not.toContain("answer book");
  });

  it("nobody agrees to their own request: the head's own goes to the controller, who sees it on the cell's page", async () => {
    const s2 = c.students[1]!;
    const { id } = await ask(c.p.hod, one, s2, 6);
    expect(await refusalOf(agree(c.p.hod, id))).toMatchObject({ key: "academics.refuseCorrectionOwn" });
    expect((await list(c.ctx("ctrl"))).items).toMatchObject([{ id, waitsFor: "EXAM_CONTROLLER", canDecide: true }]);
    // The office and the principal read it and have no button.
    expect((await list(c.p.office)).items).toMatchObject([{ id, canDecide: false }]);
    const page = await cellPage(c.ctx("ctrl"));
    expect(page).toContain(`ZZ TACEC s2, ZCA${c.suffix}, Test 1: from 5 to 6, out of 10`);
    expect(page).toContain("Waits for the controller of examinations");
    expect(await agree(c.ctx("ctrl"), id)).toEqual({ changed: true });
    expect((await totalOf(c.o1, s2))?.totalHundredths).toBe(1933);
    // Test 1 is not released: the student is told nothing of it, and does not read it.
    expect(await told(c, c.user.s2!, "academics.notifyMarkCorrected")).toEqual([]);
    expect(JSON.stringify(await releasedMarksFor(s2, c.term))).not.toContain("Test 1");
  });

  it("a refusal gives its reason and changes nothing; whoever asked may take a request back while it waits", async () => {
    const s3 = c.students[2]!;
    const { id } = await ask(c.p.teacher, two, s3, null);
    expect(await refusalOf(decideInternalCorrection(c.p.hod, id, { approve: false, note: " " }))).toMatchObject({ key: "academics.refuseCorrectionNote" });
    expect(await decideInternalCorrection(c.p.hod, id, { approve: false, note: "ZZ the roll shows a paper" })).toEqual({ changed: true });
    expect((await markOf(two, s3))?.marksTenths).toBe(150);
    expect((await told(c, c.p.teacher.user.id)).at(-1)).toMatchObject({ titleKey: "academics.notifyCorrectionRefused", body: `ZZ TACEC s3, ZCA${c.suffix}, Test 2. The mark stays: 15. Why: ZZ the roll shows a paper` });
    expect(await told(c, c.user.s3!, "academics.notifyMarkCorrected")).toEqual([]);
    expect(await refusalOf(agree(c.p.hod, id))).toMatchObject({ key: "academics.refuseCorrectionDone" });
    const next = await ask(c.p.teacher, two, s3, 16);
    expect(await refusalOf(withdrawInternalCorrection(c.p.hod, next.id))).toMatchObject({ key: "academics.refuseNotYours" });
    expect(await withdrawInternalCorrection(c.p.teacher, next.id)).toEqual({ changed: true });
    expect(await withdrawInternalCorrection(c.p.teacher, next.id)).toEqual({ changed: false });
    expect(await refusalOf(agree(c.p.hod, next.id))).toMatchObject({ key: "academics.refuseCorrectionDone" });
  });

  it("a student registered after the lock gets the marks the same way, and a total once every test has one", async () => {
    const s4 = c.students[3]!;
    await register(c, c.o1, s4);
    expect((await list(c.p.teacher, c.o1)).ask).toMatchObject({ tests: [{ name: "Test 1" }, { name: "Test 2" }], students: expect.arrayContaining([expect.objectContaining({ studentMembershipId: s4, marks: {} })]) });
    who.ctx = c.p.teacher;
    const form = new FormData();
    for (const [k, v] of Object.entries({ offeringId: c.o1, studentMembershipId: s4, componentId: one, marks: "7", reason: "ZZ joined on 1 October" })) form.set(k, v);
    expect(await askCorrectionAction(FORM_IDLE, form)).toMatchObject({ ok: true });
    expect(await offeringPage(c.p.hod, c.o1)).toContain("Test 1: from no mark or AB to 7, out of 10");
    const [item] = (await list(c.p.hod)).items as InternalCorrection[];
    who.ctx = c.p.hod;
    const answer = new FormData();
    for (const [k, v] of Object.entries({ offeringId: c.o1, correctionId: item!.id, note: "", approve: "1" })) answer.set(k, v);
    expect(await decideCorrectionAction(FORM_IDLE, answer)).toMatchObject({ ok: true });
    // Half of the tests is no total.
    expect(await totalOf(c.o1, s4)).toBeUndefined();
    await agree(c.p.hod, (await ask(c.p.teacher, two, s4, 18)).id);
    expect((await totalOf(c.o1, s4))?.totalHundredths).toBe(1900);
  });
});

describe("a result that is out", () => {
  let c: Mine;
  let two = "";
  let session = "";
  const s = (n: number) => c.students[n - 1]!;
  beforeAll(async () => {
    on("2026-11-20");
    c = await college("Result", 4);
    [, two] = await tests(c, c.o1, [5, 5, 5, 5], [3, 12, 12, 12]);
    await tests(c, c.o2, [8, 8, 8, 8], [18, 18, 18, 18]);
    await lock(c, c.o1);
    await lock(c, c.o2);
    session = await c.session("ZZ Winter");
    // Seven internal and 28 external of a hundred: s1 fails by five.
    for (const [n, st] of c.students.entries()) for (const k of [c.c1, c.c2]) await c.mark(session, k, st, n === 0 && k === c.c1 ? 28_000 : 45_000);
    // The university's file gave the same total for s2, and a figure of its own for s3.
    await db.examMark.updateMany({ where: { sessionId: session, courseId: c.c1, studentMembershipId: s(2) }, data: { internalMilli: 13_000 } });
    await db.examMark.updateMany({ where: { sessionId: session, courseId: c.c1, studentMembershipId: s(3) }, data: { internalMilli: 17_000 } });
  }, 60_000);

  it("a draft worked out before the correction does not go out", async () => {
    const draft = await compute(c.ctx("ctrl"), session);
    const { id } = await ask(c.p.teacher, two, s(4), 15);
    await agree(c.p.hod, id);
    later();
    expect(await refusalOf(publishRun(c.ctx("ctrl"), session, draft))).toMatchObject({ key: "examCell.refuseRunStale" });
    const fresh = await compute(c.ctx("ctrl"), session);
    await publishRun(c.ctx("ctrl"), session, fresh);
    later();
    expect(await verdict(session, c.c1, s(4))).toMatchObject({ internalMilli: 15_000 });
    expect(await verdict(session, c.c1, s(1))).toMatchObject({ internalMilli: 7_000, status: "ATKT" });
  });

  it("the controller agrees to it, and the published result stands until the cell's corrected run is published", async () => {
    const { id } = await ask(c.p.teacher, two, s(1), 21);
    expect((await list(c.p.teacher)).items).toMatchObject([{ id, waitsFor: "EXAM_CONTROLLER" }]);
    expect(await told(c, c.user.ctrl!, "academics.notifyCorrectionAsked")).toMatchObject([{ url: "/exam-cell" }]);
    expect(await refusalOf(agree(c.p.hod, id))).toMatchObject({ key: "academics.refuseCorrectionCell" });
    await agree(c.ctx("dual"), id);
    later();
    expect((await totalOf(c.o1, s(1)))?.totalHundredths).toBe(1900);
    expect(await verdict(session, c.c1, s(1))).toMatchObject({ internalMilli: 7_000, status: "ATKT" });
    // Not released, but the result is out: the student is told, and that the result stands for now.
    expect(await told(c, c.user.s1!, "academics.notifyMarkCorrected")).toMatchObject([{ body: "Test 2: 21 out of 30. Before: 3. Your published result stays as it is until the college publishes a corrected one." }]);
    expect((await list(c.ctx("ctrl"))).items).toMatchObject([{ id, status: "AGREED", results: [{ sessionId: session, state: "RERUN", computed: false }] }]);
    expect(await cellPage(c.ctx("ctrl"))).toContain("was worked out before this correction");

    const run = await compute(c.ctx("ctrl"), session, "ZZ internal mark corrected");
    // Computed, and not published yet: the line no longer asks the cell for it.
    expect((await list(c.ctx("ctrl"))).items).toMatchObject([{ id, results: [{ state: "RERUN", computed: true }] }]);
    const waits = await cellPage(c.ctx("ctrl"));
    expect(waits).toContain("is computed with this correction. It waits to be published by the principal.");
    expect(waits).not.toContain("was worked out before this correction");
    expect(await refusalOf(publishRun(c.ctx("dual"), session, run))).toMatchObject({ key: "examCell.refuseRepublishPrincipal" });
    // Another mark written meanwhile: that run cannot go out any more, and the line asks the cell for another, not the principal for nothing.
    later();
    await db.examMark.updateMany({ where: { sessionId: session, courseId: c.c1, studentMembershipId: s(2) }, data: { updatedAt: new Date() } });
    expect(await refusalOf(publishRun(c.ctx("dual", "PRINCIPAL"), session, run))).toMatchObject({ key: "examCell.refuseRunStale" });
    expect((await list(c.ctx("ctrl"))).items).toMatchObject([{ id, results: [{ state: "RERUN", computed: false }] }]);
    expect(await cellPage(c.ctx("ctrl"))).toContain("was worked out before this correction");
    later();
    const again = await compute(c.ctx("ctrl"), session, "ZZ computed again after another mark");
    expect((await list(c.ctx("ctrl"))).items).toMatchObject([{ id, results: [{ state: "RERUN", computed: true }] }]);
    // Two people stand behind an agreed correction already: whoever agreed as controller and is the principal too publishes it.
    await publishRun(c.ctx("dual", "PRINCIPAL"), session, again);
    expect(await verdict(session, c.c1, s(1))).toMatchObject({ internalMilli: 19_000, externalMilli: 28_000, status: "PASS" });
    expect((await list(c.ctx("ctrl"))).items).toEqual([]);
    expect((await list(c.p.teacher, c.o1)).items.find((i) => i.id === id)).toMatchObject({ status: "AGREED", results: [] });
  });

  it("a total the university's file copied changes with it; a figure of its own does not", async () => {
    later();
    for (const [n, to] of [[2, 21], [3, 21]] as const) await decideInternalCorrection(c.ctx("ctrl2"), (await ask(c.p.teacher, two, s(n), to)).id, { approve: true, note: "ZZ the desk read the book again" });
    // Nobody waits for a corrected result that will not come; and what the staff wrote to each other is in no student's notice.
    const notice = async (n: number) => (await db.notification.findMany({ where: { userId: c.user[`s${n}`]!, titleKey: "academics.notifyMarkCorrected" }, orderBy: { createdAt: "asc" }, select: { body: true, titleVars: true, bodyVars: true } })).at(-1)!;
    expect((await notice(2)).body).toBe("Test 2: 21 out of 30. Before: 12. Your published result stays as it is until the college publishes a corrected one.");
    expect((await notice(3)).body).toBe("Test 2: 21 out of 30. Before: 12. Your published result keeps the university's own figure.");
    for (const n of [2, 3]) expect(JSON.stringify(await notice(n))).not.toContain("read the book again");
    later();
    const latest = (n: number) => db.examMark.findFirstOrThrow({ where: { sessionId: session, courseId: c.c1, studentMembershipId: s(n) }, orderBy: { version: "desc" } });
    expect(await latest(2)).toMatchObject({ version: 2, internalMilli: 19_000, externalMilli: 45_000, source: "CORRECTION", enteredByUserId: c.user.ctrl2 });
    expect((await latest(2)).reason).toContain(REASON);
    expect(await latest(3)).toMatchObject({ version: 1, internalMilli: 17_000 });
    const items = (await list(c.ctx("ctrl"))).items;
    expect(items.map((i) => [i.studentMembershipId, i.results[0]?.state])).toEqual([[s(2), "RERUN"]]);
    expect((await list(c.p.teacher, c.o1)).items.find((i) => i.studentMembershipId === s(3))).toMatchObject({ results: [{ state: "UNIVERSITY" }] });
  });
});

describe("where the usual one does not answer", () => {
  /** A class whose marks are closed and that has sat its papers, the result not worked out yet. */
  async function sat(tag: string) {
    on("2026-11-20");
    const c = await college(tag);
    const [, two] = await tests(c, c.o1, [5, 5, 5], [12, 12, 12]);
    await tests(c, c.o2, [8, 8, 8], [18, 18, 18]);
    await lock(c, c.o1);
    await lock(c, c.o2);
    const session = await c.session(`ZZ ${tag}`);
    for (const st of c.students) for (const k of [c.c1, c.c2]) await c.mark(session, k, st, 45_000);
    return { c, two, session };
  }
  const ASKED = "academics.notifyCorrectionAsked";
  const leave = (c: Mine, ...roles: string[]) => db.membership.updateMany({ where: { schoolId: c.id, role: { in: roles } }, data: { status: "LEFT", leftAt: new Date() } });
  const waitingFor = async (c: Mine) => (await principalCollege(c.ctx("principal"))).correctionsWaiting;

  it("the college's only controller teaches the course: with the result out the principal answers, is told, and finds it on both pages", async () => {
    const { c, two, session } = await sat("Alone");
    await publishRun(c.ctx("ctrl"), session, await compute(c.ctx("ctrl"), session));
    later();
    await leave(c, "EXAM_CONTROLLER");
    const own = await db.membership.create({ data: { userId: c.p.teacher.user.id, schoolId: c.id, role: "EXAM_CONTROLLER", status: "ACTIVE" }, select: { id: true } });
    expect(await waitingFor(c)).toBe(0);
    const { id } = await ask(c.p.teacher, two, c.students[0]!, 21);
    expect(await told(c, c.user.principal!, ASKED)).toMatchObject([{ url: "/exam-cell" }]);
    expect(await told(c, c.p.hod.user.id, ASKED)).toEqual([]);
    expect((await list(c.ctx("principal"))).items).toMatchObject([{ id, waitsFor: "PRINCIPAL", canDecide: true }]);
    expect((await list(c.p.office)).items).toMatchObject([{ id, waitsFor: "PRINCIPAL", canDecide: false }]);
    expect(await waitingFor(c)).toBe(1);
    expect(await cellPage(c.ctx("principal"))).toContain("Waits for the principal");
    expect(await refusalOf(agree(c.p.hod, id))).toMatchObject({ key: "academics.refuseCorrectionPrincipal", status: 409 });
    expect(await refusalOf(agree({ ...c.p.teacher, role: "EXAM_CONTROLLER" as never, membershipId: own.id }, id))).toMatchObject({ key: "academics.refuseCorrectionOwn" });
    expect(await agree(c.ctx("principal"), id)).toEqual({ changed: true });
    expect((await markOf(two, c.students[0]!))?.marksTenths).toBe(210);
    expect(await waitingFor(c)).toBe(0);
  });

  it("where nobody else could answer it is refused, and nothing is written or sent", async () => {
    const { c, two, session } = await sat("Nobody");
    await publishRun(c.ctx("ctrl"), session, await compute(c.ctx("ctrl"), session));
    later();
    await leave(c, "EXAM_CONTROLLER", "PRINCIPAL");
    expect(await refusalOf(ask(c.p.teacher, two, c.students[0]!, 21))).toMatchObject({ key: "academics.refuseCorrectionNobody", status: 409 });
    expect(await db.internalCorrection.count({ where: { schoolId: c.id } })).toBe(0);
    expect(await db.notification.count({ where: { schoolId: c.id, titleKey: ASKED } })).toBe(0);
  });

  it("one that waited for the head when the result came out passes to the controller, who is told then and not again", async () => {
    const { c, two, session } = await sat("Passed");
    const draft = await compute(c.ctx("ctrl"), session);
    const { id } = await ask(c.p.teacher, two, c.students[0]!, 21);
    // The head's own waits for the controller from the start, who is told as it is asked.
    await ask(c.p.hod, two, c.students[1]!, 21);
    const heard = async () => [await told(c, c.user.ctrl!, ASKED), await told(c, c.p.hod.user.id, ASKED), await told(c, c.user.principal!, ASKED)].map((x) => x.length);
    expect(await heard()).toEqual([1, 1, 0]);
    await publishRun(c.ctx("ctrl"), session, draft);
    expect(await heard()).toEqual([2, 1, 0]);
    expect((await told(c, c.user.ctrl!, ASKED)).at(-1)).toMatchObject({ url: "/exam-cell", body: expect.stringContaining("ZZ TACEC s1") });
    expect((await list(c.ctx("ctrl"))).items.find((i) => i.id === id)).toMatchObject({ waitsFor: "EXAM_CONTROLLER", canDecide: true });
    later();
    await publishRun(c.ctx("principal"), session, await compute(c.ctx("ctrl"), session, "ZZ worked out again"));
    expect(await heard()).toEqual([2, 1, 0]);
    // Nor when another examination with the same course is out for the first time.
    const next = await c.session("ZZ Passed again", { kind: "SUPPLEMENTARY", students: c.students.slice(0, 1), courses: [{ courseId: c.c1, kind: "BACKLOG" }] });
    await c.mark(next, c.c1, c.students[0]!, 45_000);
    await publishRun(c.ctx("ctrl"), next, await compute(c.ctx("ctrl"), next));
    expect(await heard()).toEqual([2, 1, 0]);
  });
});

describe("the edges", () => {
  it("one setting says who agrees", () => {
    const by = (resultOut: boolean, anotherHead: boolean, anotherController: boolean) => agreesTo({ resultOut, anotherHead, anotherController });
    expect([by(false, true, true), by(false, true, false), by(true, true, true), by(false, false, true), by(true, true, false), by(false, false, false)]).toEqual(["HOD", "HOD", "EXAM_CONTROLLER", "EXAM_CONTROLLER", "PRINCIPAL", "PRINCIPAL"]);
  });

  it("an approved grace to pass comes off when the corrected mark makes it needless", async () => {
    on("2026-11-20");
    const c = await college("Grace");
    // No floor of the paper's own: only the total can fall short.
    const { passingRules } = await db.scheme.findUniqueOrThrow({ where: { id: c.schemeId } });
    await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: JSON.stringify({ ...JSON.parse(passingRules!), minExternalPercent: 30 }) } });
    const [, two] = await tests(c, c.o1, [5, 5, 5], [12, 12, 12]);
    await tests(c, c.o2, [8, 8, 8], [18, 18, 18]);
    await lock(c, c.o1);
    await lock(c, c.o2);
    const session = await c.session("ZZ Grace");
    for (const [n, st] of c.students.entries()) for (const k of [c.c1, c.c2]) await c.mark(session, k, st, n === 0 && k === c.c1 ? 25_000 : 45_000);
    const s1 = c.students[0]!;
    // 13 and 25 of a hundred: two marks of grace to forty.
    const { id } = await proposeGrace(c.ctx("ctrl"), session, { courseId: c.c1, studentMembershipId: s1, marks: 2, rule: "TO_PASS", reason: "ZZ ordinance" });
    await decideGrace(c.ctx("principal"), id!, { approve: true });
    const latest = () => db.examMark.findFirstOrThrow({ where: { sessionId: session, courseId: c.c1, studentMembershipId: s1 }, orderBy: { version: "desc" } });
    expect((await latest()).graceMilli).toBe(2000);
    await agree(c.p.hod, (await ask(c.p.teacher, two, s1, 21)).id);
    expect(await latest()).toMatchObject({ graceMilli: 0, externalMilli: 25_000, source: "CORRECTION" });
  });

  it("a student who moved to another class since: the old class's mark is not changed, and the request can only be refused", async () => {
    on("2026-10-05");
    const c = await college("Moved");
    const [, two] = await tests(c, c.o1, [8, 5, 6], [12, 18, 15]);
    await releaseComponent(c.p.hod, two);
    const s1 = c.students[0]!;
    const { id } = await ask(c.p.teacher, two, s1, 21);
    await db.courseRegistration.updateMany({ where: { schoolId: c.id, offeringId: c.o1, studentMembershipId: s1 }, data: { status: "DROPPED" } });
    expect(await refusalOf(agree(c.p.hod, id))).toMatchObject({ key: "academics.refuseNotRegistered", status: 409 });
    expect((await markOf(two, s1))?.marksTenths).toBe(120);
    expect(await told(c, c.user.s1!, "academics.notifyMarkCorrected")).toEqual([]);
    expect(await decideInternalCorrection(c.p.hod, id, { approve: false, note: "ZZ moved to the other class" })).toEqual({ changed: true });
  });

  it("a result held back is not out: the head agrees, and the result once released holds the corrected mark", async () => {
    on("2026-11-20");
    const c = await college("Held");
    const [, two] = await tests(c, c.o1, [5, 5, 5], [12, 12, 12]);
    await tests(c, c.o2, [8, 8, 8], [18, 18, 18]);
    await lock(c, c.o1);
    await lock(c, c.o2);
    const session = await c.session("ZZ Held");
    for (const st of c.students) for (const k of [c.c1, c.c2]) await c.mark(session, k, st, 45_000);
    const s1 = c.students[0]!;
    await holdResult(c.ctx("ctrl"), session, { studentMembershipId: s1, reason: "RECORD_CHECK" });
    await publishRun(c.ctx("ctrl"), session, await compute(c.ctx("ctrl"), session));
    later();
    await agree(c.p.hod, (await ask(c.p.teacher, two, s1, 21)).id);
    later();
    await releaseResult(c.ctx("ctrl"), session, { studentMembershipId: s1 });
    later();
    await publishRun(c.ctx("principal"), session, await compute(c.ctx("ctrl"), session, "ZZ released"));
    expect(await verdict(session, c.c1, s1)).toMatchObject({ internalMilli: 19_000 });
    expect((await list(c.ctx("ctrl"))).items).toEqual([]);
  });

  it("the doors: a student and a guardian are refused, another college finds nothing, and a mark is typed to one place", async () => {
    on("2026-10-05");
    const [c, other] = [await college("Doors"), await college("Doors2", 1)];
    const [, two] = await tests(c, c.o1, [8, 5, 6], [12, 18, 15]);
    await lock(c, c.o1);
    const s1 = c.students[0]!;
    const { GET, POST } = await import("@/app/api/v1/academics/internal/corrections/route");
    const decide = (await import("@/app/api/v1/academics/internal/corrections/[correctionId]/decide/route")).POST;
    const withdraw = (await import("@/app/api/v1/academics/internal/corrections/[correctionId]/withdraw/route")).POST;
    const url = "http://zz.test/api/v1/academics/internal/corrections";
    const sent = (as: ActiveContext, body: object) => ((who.ctx = as), POST(new Request(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } })));
    const answered = (as: ActiveContext, id: string, body: object) => ((who.ctx = as), decide(new Request(`${url}/${id}/decide`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ correctionId: id }) }));
    const read = (as: ActiveContext, query = "") => ((who.ctx = as), GET(new Request(`${url}${query}`)));
    const body = { componentId: two, studentMembershipId: s1, marks: 21, reason: REASON };
    for (const as of [c.ctx("s1"), { ...c.ctx("s1"), role: "PARENT" as never }]) {
      expect((await sent(as, body)).status).toBe(403);
      expect((await read(as, `?offeringId=${c.o1}`)).status).toBe(403);
    }
    expect((await sent(c.p.teacher, { ...body, marks: 21.25 })).status).toBe(422);
    expect((await sent(c.p.teacher, { ...body, marks: -1 })).status).toBe(422);
    expect((await sent(other.p.teacher, body)).status).toBe(422);
    const made = await sent(c.p.teacher, { ...body, marks: 20.7 });
    expect(made.status).toBe(200);
    const row = await db.internalCorrection.findFirstOrThrow({ where: { schoolId: c.id } });
    expect(row.toTenths).toBe(207);
    expect((await read(other.p.hod, `?offeringId=${c.o1}`)).status).toBe(404);
    expect((await answered(other.p.hod, row.id, { approve: true })).status).toBe(404);
    expect((await answered(c.p.teacher, row.id, { approve: true })).status).toBe(403);
    who.ctx = other.p.teacher;
    expect(await (await withdraw(new Request(url, { method: "POST" }), { params: Promise.resolve({ correctionId: row.id }) })).json()).toEqual({ changed: false });
    expect((await db.internalCorrection.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("PENDING");
    expect((await answered(c.p.hod, row.id, { approve: true })).status).toBe(200);
    expect((await totalOf(c.o1, s1))?.totalHundredths).toBe(2180);
  });

  it("a course with its own table of marks: the part of the test moves and its sum with it", async () => {
    on("2026-10-05");
    const c = await college("Table");
    const plan = marksPlanSchema.parse({ parts: [["TW", "Term work", "COLLEGE", 10, "TERM_WORK"], ["CP", "Class practical", "COLLEGE", 20, "PRACTICAL"], ["ESE", "Written", "EXAMINATION", 70, "WRITTEN"]].map(([key, name, givenBy, max, kind]) => ({ key, name, short: key, kind, head: null, givenBy, max, minPercent: 40 })), heads: [], minPercent: null, resit: "PARTS" });
    await db.course.update({ where: { id: c.c1 }, data: { marksPlan: JSON.stringify(plan) } });
    const [, two] = await tests(c, c.o1, [8, 5, 6], [12, 18, 15], ["TW", "CP"]);
    await lock(c, c.o1);
    const s1 = c.students[0]!;
    expect(await totalOf(c.o1, s1)).toMatchObject({ totalHundredths: 1600, parts: { TW: 800, CP: 800 } });
    await agree(c.p.hod, (await ask(c.p.teacher, two, s1, 21)).id);
    expect(await totalOf(c.o1, s1)).toMatchObject({ totalHundredths: 2200, parts: { TW: 800, CP: 1400 } });
  });

  it("a student whose total is taken from another class is corrected there, and a department with no head goes to the controller", async () => {
    on("2026-10-05");
    const c = await college("Class");
    const [, two] = await tests(c, c.o1, [8, 5, 6], [12, 18, 15]);
    await lock(c, c.o1);
    const s1 = c.students[0]!;
    const other = await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId: c.c1 }, select: { id: true } });
    await db.internalLock.create({ data: { schoolId: c.id, offeringId: other.id, termId: c.term, outOf: 30, lockedAt: new Date(), lockedByUserId: c.p.hod.user.id, totalsJson: JSON.stringify([{ studentMembershipId: s1, totalHundredths: 2000 }]) } });
    expect(await refusalOf(ask(c.p.teacher, two, s1, 21))).toMatchObject({ key: "academics.refuseCorrectionClassShared", vars: { course: `ZCA${c.suffix}` } });
    await db.department.update({ where: { id: c.dept }, data: { hodMembershipId: null } });
    const { id } = await ask(c.p.teacher, two, c.students[1]!, 21);
    expect((await list(c.ctx("ctrl"))).items).toMatchObject([{ id, waitsFor: "EXAM_CONTROLLER", canDecide: true }]);
    expect(await agree(c.ctx("ctrl"), id)).toEqual({ changed: true });
  });
});

const latestMark = (sessionId: string, courseId: string, studentMembershipId: string) => db.examMark.findFirstOrThrow({ where: { sessionId, courseId, studentMembershipId }, orderBy: { version: "desc" } });
/** The university's file as it is pasted: the student by roll number here, then the college's mark and the university's. */
const fileOf = (c: College, code: string, rows: [number, ...(number | string)[]][], head = "SEAT_NO,COURSE_CODE,INTERNAL,EXTERNAL") => [head, ...rows.map(([n, ...rest]) => [`ZC${n}${c.suffix}`, code, ...rest].join(","))].join("\n");

describe("the university's file imported again after a correction", () => {
  let c: Mine;
  let two = "";
  let session = "";
  const s = (n: number) => c.students[n - 1]!;
  const send = async (at: string, rows: [number, ...(number | string)[]][]) => examMarksImportResultSchema.parse(await importMarks(c.ctx("ctrl"), at, fileOf(c, `ZCA${c.suffix}`, rows)));
  beforeAll(async () => {
    on("2026-11-20");
    c = await college("Again", 5);
    [, two] = await tests(c, c.o1, [5, 5, 5, 5, 5], [12, 12, 12, 12, 12]);
    await tests(c, c.o2, [8, 8, 8, 8, 8], [18, 18, 18, 18, 18]);
    await lock(c, c.o1);
    await lock(c, c.o2);
    session = await c.session("ZZ Again");
    for (const st of c.students) await c.mark(session, c.c2, st, 45_000);
  }, 60_000);

  it("before publication: the wrong total it had copied does not come back, and the answer names the line", async () => {
    // Everybody stands at 13 here, and the third student at the university's own 17.
    expect(await send(session, [[1, 13, 45], [2, 13, 45], [3, 17, 45], [4, 13, 45]])).toMatchObject({ created: 4 });
    await agree(c.p.hod, (await ask(c.p.teacher, two, s(1), 21)).id);
    await agree(c.p.hod, (await ask(c.p.teacher, two, s(3), 21)).id);
    later();
    expect(await latestMark(session, c.c1, s(1))).toMatchObject({ version: 2, source: "CORRECTION", internalMilli: 19_000 });
    // The whole file once more, with one other student's mark revised and the fifth added.
    const done = await send(session, [[1, 13, 45], [2, 13, 46], [3, 17, 45], [4, 13, 45], [5, 13, 45]]);
    expect(await latestMark(session, c.c1, s(1))).toMatchObject({ version: 2, internalMilli: 19_000 });
    expect(done).toMatchObject({ created: 1, updated: 1, unchanged: 3, unmatched: [], internalsKept: [2] });
    expect(importReport(translator("en"), done)).toContain("The internal mark of these lines was corrected here since, and the corrected one is kept: 1. Lines: 2.");
    // A figure that was never the college's stands.
    expect(await latestMark(session, c.c1, s(3))).toMatchObject({ version: 1, internalMilli: 17_000 });
    await publishRun(c.ctx("ctrl"), session, await compute(c.ctx("ctrl"), session));
    later();
    expect(await verdict(session, c.c1, s(1))).toMatchObject({ internalMilli: 19_000 });
    expect(await verdict(session, c.c1, s(3))).toMatchObject({ internalMilli: 17_000 });
  });

  it("after publication: the corrected total stays, also where that line's own external mark is new, and the correction still waits for its run", async () => {
    for (const n of [2, 4]) await agree(c.ctx("ctrl2"), (await ask(c.p.teacher, two, s(n), 21)).id);
    later();
    const states = async () => (await list(c.ctx("ctrl"))).items.map((i) => [i.studentMembershipId, i.results[0]?.state]).sort();
    const due = [[s(2), "RERUN"], [s(4), "RERUN"]].sort();
    expect(await states()).toEqual(due);
    const done = await send(session, [[1, 13, 45], [2, 13, 46], [3, 17, 50], [4, 13, 47], [5, 13, 45]]);
    expect(await states()).toEqual(due);
    expect(done).toMatchObject({ created: 2, unchanged: 3, internalsKept: [2, 3, 5] });
    expect(await latestMark(session, c.c1, s(2))).toMatchObject({ version: 2, internalMilli: 19_000, externalMilli: 46_000 });
    expect(await latestMark(session, c.c1, s(4))).toMatchObject({ version: 3, source: "IMPORT", internalMilli: 19_000, externalMilli: 47_000 });
    later();
    await publishRun(c.ctx("principal"), session, await compute(c.ctx("ctrl"), session, "ZZ corrected"));
    later();
    for (const n of [1, 2, 4]) expect(await verdict(session, c.c1, s(n))).toMatchObject({ internalMilli: 19_000 });
    expect(await states()).toEqual([]);
    // A figure the university gives for the first time is its own.
    expect(await send(session, [[1, 14, 45]])).not.toHaveProperty("internalsKept");
    expect(await latestMark(session, c.c1, s(1))).toMatchObject({ version: 3, internalMilli: 14_000 });
  });

  it("the file that comes for the first time after two corrections: either of the totals before them is the copied one", async () => {
    await agree(c.ctx("ctrl2"), (await ask(c.p.teacher, two, s(2), 24)).id);
    later();
    expect((await totalOf(c.o1, s(2)))?.totalHundredths).toBe(2100);
    const next = await c.session("ZZ Again later");
    const done = await send(next, [[1, 13, 45], [2, 13, 45], [3, 19, 45], [5, 13, 45]]);
    // The third is right as it is; the fifth was never corrected.
    expect(done).toMatchObject({ created: 4, internalsKept: [2, 3] });
    const got = async (n: number) => (await latestMark(next, c.c1, s(n))).internalMilli;
    expect([await got(1), await got(2), await got(3), await got(5)]).toEqual([19_000, 21_000, 19_000, 13_000]);
    expect(await send(next, [[2, 19, 45]])).toMatchObject({ unchanged: 1, internalsKept: [2] });
    expect(await got(2)).toBe(21_000);
  });

  it("whoever joined after the lock had no total before the last test's mark: half of one is the university's own figure", async () => {
    const c2 = await college("AgainLate", 2);
    const [late] = c2.students;
    await db.courseRegistration.deleteMany({ where: { schoolId: c2.id, offeringId: c2.o1, studentMembershipId: late! } });
    const ids: string[] = [];
    for (const [name, maxMarks, weight, mark] of [["Test 1", 10, 10, 5], ["Test 2", 30, 20, 12]] as const) {
      const { id } = await saveComponent(c2.p.teacher, c2.o1, { name, kind: "UNIT_TEST", maxMarks, weight, coCodes: [] } as never);
      await saveInternalMarks(c2.p.teacher, c2.o1, { componentId: id, entries: [{ studentMembershipId: c2.students[1]!, marks: mark }] });
      await moderateComponent(c2.p.colleague, id);
      ids.push(id);
    }
    await lock(c2, c2.o1);
    await register(c2, c2.o1, late!);
    for (const [i, mark] of [[0, 7], [1, 12]] as const) {
      await agree(c2.p.hod, (await ask(c2.p.teacher, ids[i]!, late!, mark)).id);
      later();
    }
    await agree(c2.p.hod, (await ask(c2.p.teacher, ids[1]!, late!, 21)).id);
    expect((await totalOf(c2.o1, late!))?.totalHundredths).toBe(2100);
    const at = await c2.session("ZZ Late");
    const code = `ZCA${c2.suffix}`;
    expect(await importMarks(c2.ctx("ctrl"), at, fileOf(c2, code, [[1, 7, 45]]))).not.toHaveProperty("internalsKept");
    expect((await latestMark(at, c2.c1, late!)).internalMilli).toBe(7_000);
    expect(await importMarks(c2.ctx("ctrl"), at, fileOf(c2, code, [[1, 15, 45]]))).toMatchObject({ internalsKept: [2] });
    expect((await latestMark(at, c2.c1, late!)).internalMilli).toBe(21_000);
  });

  it("of a course marked by parts, the same", async () => {
    on("2026-11-20");
    const p = await college("AgainParts", 2);
    const plan = marksPlanSchema.parse({ parts: [["IN", "ZZ Internal", "COLLEGE", 30], ["TH", "ZZ Theory", "EXAMINATION", 40], ["PR", "ZZ Practical", "EXAMINATION", 30]].map(([key, name, givenBy, max]) => ({ key, name, short: key, kind: "WRITTEN", head: null, givenBy, max, minPercent: 40 })), heads: [], minPercent: null, resit: "PARTS" });
    await db.course.update({ where: { id: p.c1 }, data: { marksPlan: JSON.stringify(plan) } });
    const [, second] = await tests(p, p.o1, [5, 5], [12, 12], ["IN", "IN"]);
    await lock(p, p.o1);
    const at = await p.session("ZZ Parts", { courses: [{ courseId: p.c1, kind: "REGULAR" }] });
    const [s1, s2] = p.students;
    const paste = (rows: [number, string, number][]) => importMarks(p.ctx("ctrl"), at, fileOf(p, `ZCA${p.suffix}`, rows, "SEAT_NO,COURSE_CODE,PART,MARKS"));
    const of = (n: number, internal: number, theory = 30): [number, string, number][] => [[n, "TH", theory], [n, "IN", internal], [n, "PR", 20]];
    expect(await paste(of(1, 13))).toMatchObject({ created: 1 });
    for (const st of [s1!, s2!]) await agree(p.p.hod, (await ask(p.p.teacher, second, st, 21)).id);
    later();
    expect(await latestMark(at, p.c1, s1!)).toMatchObject({ version: 2, internalMilli: 19_000 });
    expect(await publishNeedsPrincipal(p.ctx("ctrl"), at)).toBe(false);
    expect(await paste([...of(1, 13), ...of(2, 13)])).toMatchObject({ created: 1, unchanged: 1, internalsKept: [3, 6] });
    expect(await latestMark(at, p.c1, s1!)).toMatchObject({ version: 2, internalMilli: 19_000 });
    expect(await latestMark(at, p.c1, s2!)).toMatchObject({ version: 1, internalMilli: 19_000 });
    expect(await paste(of(1, 13, 31))).toMatchObject({ created: 1, internalsKept: [3] });
    expect(await latestMark(at, p.c1, s1!)).toMatchObject({ version: 3, internalMilli: 19_000, externalMilli: 51_000 });
    expect(await paste(of(1, 18, 31))).not.toHaveProperty("internalsKept");
    expect(await latestMark(at, p.c1, s1!)).toMatchObject({ version: 4, internalMilli: 18_000 });
  });
});

describe("who publishes a run with a corrected internal mark", () => {
  /** One controller, who teaches the course; one principal; no other controller. */
  async function small(tag: string) {
    on("2026-11-20");
    const c = await college(tag);
    const [, two] = await tests(c, c.o1, [5, 5, 5], [12, 12, 12]);
    await tests(c, c.o2, [8, 8, 8], [18, 18, 18]);
    await lock(c, c.o1);
    await lock(c, c.o2);
    await db.membership.updateMany({ where: { schoolId: c.id, role: "EXAM_CONTROLLER" }, data: { status: "LEFT", leftAt: new Date() } });
    const own = await db.membership.create({ data: { userId: c.p.teacher.user.id, schoolId: c.id, role: "EXAM_CONTROLLER", status: "ACTIVE" }, select: { id: true } });
    const session = await c.session(`ZZ ${tag}`);
    for (const st of c.students) for (const k of [c.c1, c.c2]) await c.mark(session, k, st, 45_000);
    return { c, two, session, cell: { ...c.p.teacher, role: "EXAM_CONTROLLER" as never, membershipId: own.id } as ActiveContext };
  }

  it("the principal who agreed, as the only one who could, publishes it; what they changed alone still waits for another", async () => {
    const { c, two, session, cell } = await small("Publisher");
    await publishRun(cell, session, await compute(cell, session));
    later();
    await agree(c.ctx("principal"), (await ask(c.p.teacher, two, c.students[0]!, 21)).id);
    later();
    const run = await compute(cell, session, "ZZ internal mark corrected");
    expect(await refusalOf(publishRun(cell, session, run))).toMatchObject({ key: "examCell.refuseRepublishPrincipal" });
    await publishRun(c.ctx("principal"), session, run);
    later();
    expect(await verdict(session, c.c1, c.students[0]!)).toMatchObject({ internalMilli: 19_000 });
    // An external mark that this account changed as controller, with nobody beside them.
    const both = await db.membership.create({ data: { userId: c.user.principal!, schoolId: c.id, role: "EXAM_CONTROLLER", status: "ACTIVE" }, select: { id: true } });
    await correctMark({ ...c.ctx("principal"), role: "EXAM_CONTROLLER" as never, membershipId: both.id }, session, { courseId: c.c2, studentMembershipId: c.students[1]!, marks: 50, absent: false, reason: "ZZ re-totalled" });
    later();
    expect(await refusalOf(publishRun(c.ctx("principal"), session, await compute(cell, session, "ZZ again")))).toMatchObject({ key: "collegeDesks.refuseOwnAsk" });
  });

  it("the first result, where the file had copied the total: the controller publishes it as any first one", async () => {
    const { c, two, session, cell } = await small("Copied");
    await db.examMark.updateMany({ where: { sessionId: session, courseId: c.c1 }, data: { internalMilli: 13_000 } });
    await db.department.update({ where: { id: c.dept }, data: { hodMembershipId: null } });
    await agree(c.ctx("principal"), (await ask(c.p.teacher, two, c.students[0]!, 21)).id);
    later();
    expect(await latestMark(session, c.c1, c.students[0]!)).toMatchObject({ version: 2, source: "CORRECTION", internalMilli: 19_000 });
    expect(await publishNeedsPrincipal(cell, session)).toBe(false);
    await publishRun(cell, session, await compute(cell, session));
    expect(await verdict(session, c.c1, c.students[0]!)).toMatchObject({ internalMilli: 19_000 });
  });

  it("a request that waited for the head goes to the controller with the released student's first result, told once", async () => {
    on("2026-11-20");
    const c = await college("Released");
    const [, two] = await tests(c, c.o1, [5, 5, 5], [12, 12, 12]);
    await tests(c, c.o2, [8, 8, 8], [18, 18, 18]);
    await lock(c, c.o1);
    await lock(c, c.o2);
    const session = await c.session("ZZ Released");
    for (const st of c.students) for (const k of [c.c1, c.c2]) await c.mark(session, k, st, 45_000);
    const s1 = c.students[0]!;
    await holdResult(c.ctx("ctrl"), session, { studentMembershipId: s1, reason: "RECORD_CHECK" });
    await publishRun(c.ctx("ctrl"), session, await compute(c.ctx("ctrl"), session));
    later();
    await ask(c.p.teacher, two, s1, 21);
    const heard = async () => (await told(c, c.user.ctrl!, "academics.notifyCorrectionAsked")).length;
    expect(await heard()).toBe(0);
    await releaseResult(c.ctx("ctrl"), session, { studentMembershipId: s1 });
    later();
    await publishRun(c.ctx("principal"), session, await compute(c.ctx("ctrl"), session, "ZZ released"));
    later();
    expect(await heard()).toBe(1);
    await publishRun(c.ctx("principal"), session, await compute(c.ctx("ctrl"), session, "ZZ once more"));
    expect(await heard()).toBe(1);
  });
});

describe("a student who changed division", () => {
  /** Two divisions with a class of the course each. The first class is marked and locked; the second has the same two tests, still open. */
  async function moved(tag: string) {
    on("2026-10-05");
    const c = await college(tag);
    const division = async (name: string) => {
      const klass = await db.class.create({ data: { schoolId: c.id, name: `ZZ ${name}`, joinCode: `ZGD${name}${c.suffix}` }, select: { id: true } });
      return (await db.division.create({ data: { schoolId: c.id, classId: klass.id, programmeId: c.programmeId, yearOfStudy: 1, academicYear: "2026-27" }, select: { id: true } })).id;
    };
    const [divA, divB] = [await division("A"), await division("B")];
    await db.courseOffering.update({ where: { id: c.o1 }, data: { divisionId: divA } });
    await db.studentProgramme.updateMany({ where: { schoolId: c.id }, data: { divisionId: divA } });
    const [, two] = await tests(c, c.o1, [8, 5, 6], [12, 18, 15]);
    await lock(c, c.o1);
    const other = (await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId: c.c1, divisionId: divB, facultyMembershipId: c.p.colleague.membershipId }, select: { id: true } })).id;
    const there: string[] = [];
    for (const [name, maxMarks, weight] of [["Test 1", 10, 10], ["Test 2", 30, 20]] as const) there.push((await saveComponent(c.p.colleague, other, { name, kind: "UNIT_TEST", maxMarks, weight, coCodes: [] } as never)).id);
    const move = (student: string) => saveSeat(c.p.office, { studentMembershipId: student, programmeId: c.programmeId, schemeId: c.schemeId, entryYear: 2026, yearOfStudy: 1, semester: 1, divisionId: divB, rollNumber: null, prn: null } as Parameters<typeof saveSeat>[1]);
    return { c, two, other, there: there as [string, string], move };
  }

  it("a correction in the old class is refused and names the new one, where the mark is put right; the result holds it", async () => {
    const { c, two, other, there, move } = await moved("Moves");
    const [s1, s2] = c.students;
    const { id } = await ask(c.p.teacher, two, s1!, 21);
    expect((await move(s1!)).registrations!.carried).toMatchObject([{ courseCode: `ZCA${c.suffix}` }]);
    expect((await markOf(there[1], s1!))?.marksTenths).toBe(120);
    expect(await refusalOf(agree(c.p.hod, id))).toMatchObject({ key: "academics.refuseCorrectionLeftAnswer", status: 409, vars: { class: "ZZ B" } });
    expect((await markOf(two, s1!))?.marksTenths).toBe(120);
    expect(await told(c, c.user.s1!, "academics.notifyMarkCorrected")).toEqual([]);
    await decideInternalCorrection(c.p.hod, id, { approve: false, note: "ZZ put right in class B" });
    expect(await refusalOf(ask(c.p.teacher, two, s1!, 21))).toMatchObject({ key: "academics.refuseCorrectionLeft", status: 409, vars: { class: "ZZ B" } });
    // The new class's teacher types over the mark that was brought.
    expect(await saveInternalMarks(c.p.colleague, other, { componentId: there[1], entries: [{ studentMembershipId: s1!, marks: 21 }] })).toMatchObject({ saved: 1 });
    for (const k of there) await moderateComponent(c.p.hod, k);
    // Once the test is released there, a brought mark is put right by a correction in that class.
    await releaseComponent(c.p.hod, there[1]);
    await move(s2!);
    expect(await refusalOf(saveInternalMarks(c.p.colleague, other, { componentId: there[1], entries: [{ studentMembershipId: s2!, marks: 21 }] }))).toMatchObject({ key: "academics.refuseReleased" });
    await agree(c.p.hod, (await ask(c.p.colleague, there[1], s2!, 21)).id);
    await lock(c, other);
    expect((await totalOf(other, s1!))?.totalHundredths).toBe(2200);
    expect((await totalOf(other, s2!))?.totalHundredths).toBe(1900);
    // And once it is locked; the old class still names it.
    expect(await refusalOf(ask(c.p.teacher, two, s2!, 24))).toMatchObject({ key: "academics.refuseCorrectionClass", vars: { class: "ZZ B" } });
    await agree(c.p.hod, (await ask(c.p.colleague, there[1], s2!, 24)).id);
    const session = await c.session("ZZ Moves", { courses: [{ courseId: c.c1, kind: "REGULAR" }] });
    for (const st of c.students) await c.mark(session, c.c1, st, 45_000);
    await publishRun(c.ctx("ctrl"), session, await compute(c.ctx("ctrl"), session));
    expect(await verdict(session, c.c1, s1!)).toMatchObject({ internalMilli: 22_000 });
    expect(await verdict(session, c.c1, s2!)).toMatchObject({ internalMilli: 21_000 });
  });

  it("the head agrees at the moment the office moves the student: the move is seen, and nothing is written in the old class", async () => {
    const { c, two, other, there } = await moved("Moment");
    const s1 = c.students[0]!;
    const { id } = await ask(c.p.teacher, two, s1, 21);
    let answer: Promise<unknown> = Promise.resolve();
    // As the seat is saved: the new class held, the registration moved, the mark copied.
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "CourseOffering" WHERE "id" = ${other} FOR UPDATE`;
      await tx.courseRegistration.updateMany({ where: { offeringId: c.o1, studentMembershipId: s1 }, data: { status: "DROPPED" } });
      await tx.courseRegistration.create({ data: { schoolId: c.id, termId: c.term, offeringId: other, studentMembershipId: s1, kind: "CORE", status: "REGISTERED" } });
      await tx.internalMark.create({ data: { schoolId: c.id, componentId: there[1], studentMembershipId: s1, marksTenths: 120, enteredByUserId: c.p.teacher.user.id } });
      answer = refusalOf(agree(c.p.hod, id)).catch((e: Error) => e.message);
      await new Promise((done) => setTimeout(done, 1500));
    });
    expect(await answer).toMatchObject({ key: "academics.refuseCorrectionLeftAnswer" });
    expect((await markOf(two, s1))?.marksTenths).toBe(120);
  });

  it("where the new class was locked without the student the old class's total counts, and its correction is agreed to", async () => {
    const { c, two, other } = await moved("Closed");
    const [s1, s2] = c.students;
    await db.courseRegistration.updateMany({ where: { offeringId: c.o1, studentMembershipId: s1 }, data: { status: "DROPPED" } });
    await register(c, other, s1!);
    await db.internalLock.create({ data: { schoolId: c.id, offeringId: other, termId: c.term, outOf: 30, lockedAt: new Date(), lockedByUserId: c.p.hod.user.id, totalsJson: JSON.stringify([{ studentMembershipId: s2, totalHundredths: 2000 }]) } });
    await agree(c.p.hod, (await ask(c.p.teacher, two, s1!, 21)).id);
    expect((await totalOf(c.o1, s1!))?.totalHundredths).toBe(2200);
  });

  it("corrected in the old class and moved after: the file that copied the old class's first total does not bring it back", async () => {
    const { c, two, other, there, move } = await moved("MovedLater");
    const s1 = c.students[0]!;
    await agree(c.p.hod, (await ask(c.p.teacher, two, s1, 21)).id);
    later();
    await move(s1);
    for (const k of there) await moderateComponent(c.p.hod, k);
    await lock(c, other);
    const session = await c.session("ZZ Moved later", { courses: [{ courseId: c.c1, kind: "REGULAR" }] });
    expect(await importMarks(c.ctx("ctrl"), session, fileOf(c, `ZCA${c.suffix}`, [[1, 16, 45]]))).toMatchObject({ created: 1, internalsKept: [2] });
    expect((await latestMark(session, c.c1, s1)).internalMilli).toBe(22_000);
  });

  it("where the course was taken again in a later term, whoever answers reads which term's class counts, as both may bear one name", async () => {
    const { c, two } = await moved("Term");
    const s1 = c.students[0]!;
    const { id } = await ask(c.p.teacher, two, s1, 21);
    const term = await db.academicTerm.findUniqueOrThrow({ where: { id: c.term } });
    const next = await db.academicTerm.create({ data: { ...term, id: undefined, createdAt: undefined, name: "ZZ Next term", startsOn: "2027-01-01", endsOn: "2027-05-30" }, select: { id: true } });
    const { divisionId } = await db.courseOffering.findUniqueOrThrow({ where: { id: c.o1 }, select: { divisionId: true } });
    const again = await db.courseOffering.create({ data: { schoolId: c.id, termId: next.id, courseId: c.c1, divisionId }, select: { id: true } });
    await db.internalLock.create({ data: { schoolId: c.id, offeringId: again.id, termId: next.id, outOf: 30, lockedAt: new Date(), lockedByUserId: c.p.hod.user.id, totalsJson: JSON.stringify([{ studentMembershipId: s1, totalHundredths: 2000 }]) } });
    expect(await refusalOf(agree(c.p.hod, id))).toMatchObject({ key: "academics.refuseCorrectionLeftAnswer", vars: { class: "ZZ A (ZZ Next term)" } });
  });
});

describe("the words", () => {
  it("say every reason a request goes to the controller, and tell whoever answers what they can do", () => {
    for (const [locale, noHead, again] of [["en", "the department has no head", "the teacher or the head then asks again"], ["hi", "विभाग में विभागाध्यक्ष न", "फिर शिक्षक या विभागाध्यक्ष दोबारा माँगेंगे"], ["mr", "विभागाला विभागप्रमुख न", "मग शिक्षक किंवा विभागप्रमुख पुन्हा मागणी करतील"]] as const) {
      const t = translator(locale);
      expect(t("academics.refuseCorrectionCell")).toContain(noHead);
      expect(t("academics.correctionWho")).toContain(noHead);
      expect(t("academics.refuseCorrectionMoved")).toContain(again);
    }
  });
});
