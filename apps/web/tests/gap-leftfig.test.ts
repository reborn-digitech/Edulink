/**
 * Twelve figures and records the college was shown wrongly (23 December 2026): grace approved after the mark had changed
 * (FIG-1), the first-year index (FIG-2, FIG-3), activities that could not be taken off a register (FIG-4 to FIG-6),
 * graduates of June in the engineering report (FIG-7), codes on a council's return (FIG-8), a printed title of two lines
 * (FIG-9), minutes replaced without a word (FIG-10), a paper's number taken for a telephone (FIG-11) and a figure beside
 * the edge of its band (FIG-12). Every college and person here is this file's own and is removed at the end by its id.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as { React?: typeof React }).React = React;
const who = vi.hoisted(() => ({ ctx: null as never }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<typeof import("@/lib/tenancy")>()), requireUser: async () => who.ctx, requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));

import { NAAC_FRAMEWORKS, type NaacFormulaId, type NaacListCode } from "@edulink/contracts";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import * as corps from "@/lib/corps";
import * as iqac from "@/lib/iqac";
import { councilDocument, nbaFacts, type FilingSnapshot } from "@/lib/council-filings";
import { correctMark, decideGrace, examAnalytics, proposeGrace } from "@/lib/exam-cell-marks";
import { disclosureDocument } from "@/lib/iqac-filings";
import { gatherFacts } from "@/lib/iqac-facts";
import { evaluate, scaleOf, scoreOf } from "@/lib/iqac-rules";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { firstYearNote } from "@/components/exam-cell/parts";
import { ActivityRegister } from "@/components/iqac/registers";
import { ToastProvider } from "@/components/ui/toast";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";

const t = translator("en");
const STAMP = Date.now();
const TAG = randomUUID().slice(0, 8).toUpperCase();
const schools: string[] = [];
const users: string[] = [];

type Person = { userId: string; membershipId: string; schoolId: string; role: string };
async function college(label: string, modules = ["ACADEMICS", "EXAMS", "IQAC"]): Promise<string> {
  const n = schools.length;
  const { id } = await db.school.create({ data: { name: `ZZ Gap leftfig ${label} ${STAMP}`, slug: `zz-gap-leftfig-${n}-${TAG.toLowerCase()}`, code: `ZF${n}${TAG}`, contactEmail: `zz-gapleftfig-school${n}-${TAG}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE" }, select: { id: true } });
  schools.push(id);
  await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: id, module })) });
  return id;
}
async function person(schoolId: string, name: string, role: string, leftAt: Date | null = null): Promise<Person> {
  const user = await db.user.create({ data: { name: `ZZ ${name}`, email: `zz-gapleftfig-${users.length}-${TAG}@test.invalid` }, select: { id: true } });
  users.push(user.id);
  const m = await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z"), leftAt, ...(role === "STUDENT" ? { studentCode: `ZF${users.length}${TAG}` } : {}) }, select: { id: true } });
  return { userId: user.id, membershipId: m.id, schoolId, role };
}
const as = (p: Person): ActiveContext =>
  ({ sessionId: "test-session", membershipId: p.membershipId, schoolId: p.schoolId, role: p.role, user: { id: p.userId, name: "ZZ Leftfig", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", locale: "en", channels: { push: true, email: true } } } }) as unknown as ActiveContext;
const wrapped = (node: React.ReactNode) => React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node));
const draw = (node: React.ReactNode) => renderToStaticMarkup(wrapped(node)).replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
const logged = (schoolId: string, action: string) => db.auditLog.findMany({ where: { schoolId, action }, select: { targetId: true, actorUserId: true, meta: true } });

let exam: College;
beforeAll(async () => {
  exam = await makeCollege("GapLeftfig", { graceMaxPerSession: 20, students: 4 });
}, 120_000);
afterAll(async () => {
  if (exam) await exam.drop();
  for (const id of schools) await db.school.delete({ where: { id } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

/* ---------------------------------------------------------------- FIG-1 */

describe("FIG-1: grace to pass is asked again when the principal approves it", () => {
  /** 20 inside of 30 for everybody; the paper is of 70 and is passed at 28. */
  const waiting = async (name: string, student: string, marks: number, by: number, rule: "TO_PASS" | "TO_CLASS" = "TO_PASS") => {
    const s = await exam.session(name, { students: [student], status: "ASSESSMENT" });
    await exam.mark(s, exam.c1, student, marks * 1000);
    const asked = await proposeGrace(exam.ctx("ctrl"), s, { courseId: exam.c1, studentMembershipId: student, marks: by, rule, reason: "ZZ ordinance" });
    await db.resultRun.create({ data: { schoolId: exam.id, sessionId: s, number: 1, status: "PUBLISHED", computedAt: new Date(), publishedAt: new Date(), computedByUserId: exam.user.ctrl! } });
    return { s, grace: asked.id! };
  };
  const correct = (s: string, student: string, marks: number | null) => correctMark(exam.ctx("ctrl"), s, { courseId: exam.c1, studentMembershipId: student, marks, absent: marks === null, reason: "ZZ re-totalled" });
  const standing = async (s: string) => (await db.examMark.findMany({ where: { sessionId: s }, orderBy: { version: "desc" }, take: 1, select: { externalMilli: true, graceMilli: true, absent: true, source: true } }))[0];
  const approve = (grace: string) => decideGrace(exam.ctx("principal"), grace, { approve: true });

  it("26 with two asked for, corrected to 30, takes no grace: the approval is refused, the proposal still waits and can be refused", async () => {
    const student = exam.students[0]!;
    const { s, grace } = await waiting("ZZ Raised", student, 26, 2);
    await correct(s, student, 30);
    expect(await refusalOf(approve(grace))).toMatchObject({ key: "examCell.refuseGraceNotNeeded", status: 422 });
    expect(await standing(s)).toEqual({ externalMilli: 30_000, graceMilli: 0, absent: false, source: "CORRECTION" });
    expect(await db.examGrace.findUniqueOrThrow({ where: { id: grace }, select: { status: true } })).toEqual({ status: "PROPOSED" });
    await decideGrace(exam.ctx("principal"), grace, { approve: false });
    expect(await db.examGrace.findUniqueOrThrow({ where: { id: grace }, select: { status: true } })).toEqual({ status: "REFUSED" });
  });

  it("a paper corrected to an absence takes none, whatever the rule", async () => {
    const student = exam.students[1]!;
    const pass = await waiting("ZZ Absent", student, 26, 2);
    await correct(pass.s, student, null);
    expect(await refusalOf(approve(pass.grace))).toMatchObject({ key: "examCell.refuseGraceNotNeeded", status: 422 });
    const cls = await waiting("ZZ Absent, class", student, 40, 2, "TO_CLASS");
    await correct(cls.s, student, null);
    expect(await refusalOf(approve(cls.grace))).toMatchObject({ key: "examCell.refuseNoMark", status: 409 });
    expect(await standing(cls.s)).toMatchObject({ graceMilli: 0, absent: true });
  });

  it("a mark nobody corrected, or one that still fails without it, takes the grace as before", async () => {
    const student = exam.students[2]!;
    const same = await waiting("ZZ Same", student, 26, 2);
    await approve(same.grace);
    expect(await standing(same.s)).toEqual({ externalMilli: 26_000, graceMilli: 2_000, absent: false, source: "GRACE" });
    const nearer = await waiting("ZZ Nearer", student, 26, 2);
    await correct(nearer.s, student, 27);
    await approve(nearer.grace);
    expect(await standing(nearer.s)).toMatchObject({ externalMilli: 27_000, graceMilli: 2_000 });
  });
});

/* -------------------------------------------------------- FIG-2 and FIG-3 */

describe("FIG-2, FIG-3: the college has one first-year index", () => {
  const YEAR = 2025;
  const id: Record<string, string> = {};
  let principal: Person;
  const batch: string[] = [];
  const passing = JSON.stringify({ minPercentPerCourse: 40, atktLimit: 2, totalCredits: 120, internalMax: 30, externalMax: 70, minTermCredits: 0, maxTermCredits: 30 });
  const programme = async (code: string, durationYears: number, semesters: number[]) => {
    const p = (await db.programme.create({ data: { schoolId: id.school!, departmentId: id.dept!, code, name: `ZZ ${code}`, level: durationYears > 1 ? "UG" : "CERTIFICATE", durationYears, regulator: durationYears > 1 ? "AICTE" : "UGC", ...(durationYears > 1 ? { stream: "ENGINEERING" } : {}) }, select: { id: true } })).id;
    const s = (await db.scheme.create({ data: { schoolId: id.school!, programmeId: p, name: `ZZ ${code} scheme`, effectiveYear: 2024, passingRules: passing }, select: { id: true } })).id;
    const courses: string[] = [];
    for (const semester of semesters) courses.push((await db.course.create({ data: { schoolId: id.school!, schemeId: s, code: `${code}${semester}01`, name: `ZZ ${code} ${semester}`, semester, creditsL: 3 }, select: { id: true } })).id);
    return { p, s, courses };
  };
  /** A published run of one paper: each student's result and grade point. */
  const published = async (name: string, termId: string, courseId: string, on: string, rows: { student: string; status: "PASS" | "ATKT" | "FAIL"; sgpa: number }[]) => {
    const s = (await db.examSession.create({ data: { schoolId: id.school!, name: `ZZ ${name}`, kind: "REGULAR", termId, status: "PUBLISHED" }, select: { id: true } })).id;
    const run = (await db.resultRun.create({ data: { schoolId: id.school!, sessionId: s, number: 1, status: "PUBLISHED", publishedAt: new Date(`${on}T06:00:00Z`), computedByUserId: principal.userId }, select: { id: true } })).id;
    await db.courseResult.createMany({ data: rows.map((r) => ({ schoolId: id.school!, runId: run, studentMembershipId: r.student, courseId, creditsTenths: 30, internalMilli: 20_000, externalMilli: 30_000, totalMilli: 50_000, maxMilli: 100_000, grade: r.status === "PASS" ? "A" : "F", pointsTenths: r.status === "PASS" ? 80 : 0, status: r.status === "PASS" ? "PASS" : "FAIL", kind: "REGULAR" })) });
    await db.termResult.createMany({ data: rows.map((r) => ({ schoolId: id.school!, runId: run, termId, studentMembershipId: r.student, sgpaHundredths: Math.round(r.sgpa * 100), creditsAttemptedTenths: 30, creditsEarnedTenths: r.status === "PASS" ? 30 : 0, status: r.status })) });
  };

  beforeAll(async () => {
    id.school = await college("One index");
    principal = await person(id.school, "Principal", "PRINCIPAL");
    id.dept = (await db.department.create({ data: { schoolId: id.school, code: "MECH", name: "ZZ Mechanical" }, select: { id: true } })).id;
    const term = async (name: string, startsOn: string, endsOn: string) => (await db.academicTerm.create({ data: { schoolId: id.school!, name: `ZZ ${name}`, academicYear: "2025-26", startsOn, endsOn, registrationOpensOn: startsOn, registrationClosesOn: startsOn }, select: { id: true } })).id;
    id.odd = await term("Odd", "2025-07-01", "2025-11-30");
    id.even = await term("Even", "2025-12-15", "2026-05-20");
    const be = await programme("BEM", 4, [1, 2]);
    const cert = await programme("CRT", 1, [1]);
    for (let n = 0; n < 10; n += 1) batch.push((await person(id.school, `Entrant ${n}`, "STUDENT")).membershipId);
    const short: string[] = [];
    for (let n = 0; n < 6; n += 1) short.push((await person(id.school, `Certificate ${n}`, "STUDENT")).membershipId);
    await db.studentProgramme.createMany({ data: batch.map((studentMembershipId) => ({ schoolId: id.school!, studentMembershipId, programmeId: be.p, schemeId: be.s, entryYear: YEAR, semester: 3 })) });
    await db.studentProgramme.createMany({ data: short.map((studentMembershipId) => ({ schoolId: id.school!, studentMembershipId, programmeId: cert.p, schemeId: cert.s, entryYear: YEAR, semester: 1 })) });
    // Six passed everything, two keep terms and go on, two are held back.
    const how = (n: number) => (n < 6 ? ("PASS" as const) : n < 8 ? ("ATKT" as const) : ("FAIL" as const));
    await published("Odd BE", id.odd, be.courses[0]!, "2025-12-20", batch.map((student) => ({ student, status: "PASS", sgpa: 7.5 })));
    await published("Even BE", id.even, be.courses[1]!, "2026-05-28", batch.map((student, n) => ({ student, status: how(n), sgpa: n < 8 ? 7.5 : 4 })));
    await published("Odd certificate", id.odd, cert.courses[0]!, "2025-12-20", short.map((student) => ({ student, status: "PASS", sgpa: 9 })));
  }, 120_000);

  it("ten appeared and eight went on with a mean of 7.5: the engineering report and the principal's page both say 6.0", async () => {
    const page = (await examAnalytics(as(principal), id.odd)).firstYear;
    const sar = (await nbaFacts(id.school!, id.dept!, YEAR)).y1;
    expect(sar).toEqual({ appeared: 10, successful: 8, api: 6 });
    expect({ appeared: page.appeared, successful: page.wentOn, api: page.api }).toEqual(sar);
  }, 60_000);

  it("the six of a one-semester certificate are in neither figure, and the card says that they are left out", async () => {
    const page = (await examAnalytics(as(principal), id.odd)).firstYear;
    expect(page).toMatchObject({ appeared: 10, wentOn: 8, api: 6, oneSemesterLeftOut: true });
    expect(firstYearNote(t, page)).toBe(t("examCell.firstYearOneSemester"));
    expect(firstYearNote(t, { ...page, oneSemesterLeftOut: undefined })).toBeNull();
  }, 60_000);

  it("a report already filed keeps the figure it was filed with: the six who passed everything of ten", async () => {
    const before: FilingSnapshot = { teachers: {}, intake: { BEM: 60 }, placement: {} };
    const filed = await nbaFacts(id.school!, id.dept!, YEAR, { frozen: before, record: { teachers: {}, intake: {}, placement: {} } });
    expect(filed.y1).toMatchObject({ appeared: 10, successful: 6 });
    const record: FilingSnapshot = { teachers: {}, intake: {}, placement: {} };
    await nbaFacts(id.school!, id.dept!, YEAR, { frozen: null, record });
    expect(record.goneOnCounted, "a report filed from now on carries the mark").toBe(true);
    expect((await nbaFacts(id.school!, id.dept!, YEAR, { frozen: { ...before, goneOnCounted: true }, record: { ...before } })).y1.api).toBe(6);
  }, 60_000);
});

/* ---------------------------------------------------------------- FIG-7 */

describe("FIG-7: a graduate whose leaving was written with the results studied to the May before", () => {
  it("left on 20 June: graduated in the stipulated period, and not on the new year's roll; one of December is late", async () => {
    const school = await college("June");
    const dept = (await db.department.create({ data: { schoolId: school, code: "MECH", name: "ZZ Mechanical" }, select: { id: true } })).id;
    const programmeId = (await db.programme.create({ data: { schoolId: school, departmentId: dept, code: "BEM", name: "ZZ BE", level: "UG", durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
    const schemeId = (await db.scheme.create({ data: { schoolId: school, programmeId, name: "ZZ 2022", effectiveYear: 2022 }, select: { id: true } })).id;
    const student = async (name: string, status: "COMPLETED" | "LEFT", left: string) => {
      const p = await person(school, name, "STUDENT", new Date(`${left}T06:00:00Z`));
      await db.studentProgramme.create({ data: { schoolId: school, studentMembershipId: p.membershipId, programmeId, schemeId, entryYear: 2022, status: "ACTIVE" } });
      await db.programmeEnrolment.create({ data: { schoolId: school, studentMembershipId: p.membershipId, programmeId, yearOfEntry: 2022, category: "OPEN", quota: "CAP", status } });
    };
    await student("June one", "COMPLETED", "2026-06-20");
    await student("June two", "COMPLETED", "2026-07-15");
    await student("December", "COMPLETED", "2026-12-10");
    const f = await nbaFacts(school, dept, 2026);
    expect(f.batches).toEqual([{ entryYear: 2022, admitted: 3, graduated: 2, withoutBacklog: 2 }]);
    // Only the one of December studied in 2026-27. One who gave the course up in June did attend that year's first days.
    expect(f.S).toBe(1);
    await student("Gave up", "LEFT", "2026-06-20");
    expect((await nbaFacts(school, dept, 2026)).S).toBe(2);
    // A report filed before keeps its figures: nobody of the three in time, and all on the roll.
    const filed = await nbaFacts(school, dept, 2026, { frozen: { teachers: {}, intake: { BEM: 60 }, placement: {} }, record: { teachers: {}, intake: {}, placement: {} } });
    expect([filed.batches[0]!.graduated, filed.S]).toEqual([0, 4]);
  }, 60_000);
});

/* ---------------------------------------------------------------- FIG-8 */

describe("FIG-8: a council's return prints a teacher's post and degree in words", () => {
  it("in the engineering report no code is left in the teachers' tables", async () => {
    const school = await college("Words");
    const dept = (await db.department.create({ data: { schoolId: school, code: "MECH", name: "ZZ Mechanical" }, select: { id: true } })).id;
    await db.programme.create({ data: { schoolId: school, departmentId: dept, code: "BEM", name: "ZZ BE", level: "UG", durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" } });
    const p = await person(school, "Teacher", "FACULTY");
    await db.facultyRecord.create({ data: { schoolId: school, membershipId: p.membershipId, designation: "ASSOCIATE_PROFESSOR", highestQualification: "PHD", appointment: "REGULAR", departmentId: dept } });
    const doc = JSON.stringify((await councilDocument(school, "NBA_SAR", 2026, dept, { snapshot: "live" })).document);
    expect(doc).toContain(en.iqac.designation.ASSOCIATE_PROFESSOR);
    expect(doc).toContain(en.iqac.qualification.PHD);
    expect(doc).not.toMatch(/"(?:ASSOCIATE_PROFESSOR|ASSISTANT_PROFESSOR|PROFESSOR|PHD|PG|REGULAR)"/);
  }, 60_000);
});

/* ------------------------------------------------------- FIG-4 and FIG-5 */

describe("FIG-5: an activity entered wrongly is taken off the register", () => {
  let school = "";
  let desk: Person;
  let head: Person;
  let officer: Person;
  const depts: string[] = [];
  const add = (kind: string, title: string, participants: number, more: Record<string, unknown> = {}) =>
    db.activity.create({ data: { schoolId: school, kind, title, at: "2026-08-10", participants, ...more }, select: { id: true } }).then((r) => r.id);
  const heads = async () => (await gatherFacts(school, "2026-06-01", "2027-05-31", {})).facts.extensionParticipants;
  beforeAll(async () => {
    school = await college("Register");
    desk = await person(school, "Coordinator", "IQAC");
    head = await person(school, "Head", "HOD");
    officer = await person(school, "Officer", "ADMIN");
    for (const code of ["MECH", "CIVIL"]) depts.push((await db.department.create({ data: { schoolId: school, code, name: `ZZ ${code}`, ...(code === "MECH" ? { hodMembershipId: head.membershipId } : {}) }, select: { id: true } })).id);
  }, 60_000);

  it("a camp of 60 typed as 600: entered again it stays 600, and with the wrong line removed it is 60, with a line in the log", async () => {
    const wrong = await add("EXTENSION", "ZZ Blood camp", 600);
    await add("EXTENSION", "ZZ Blood camp", 60);
    expect(await heads()).toBe(600);
    const left = await iqac.removeActivity(as(desk), wrong);
    expect(left.items.map((a) => a.participants)).toEqual([60]);
    expect(await heads()).toBe(60);
    const [line] = await logged(school, "iqac.activity.remove");
    expect(line).toMatchObject({ targetId: wrong, actorUserId: desk.userId });
    expect(JSON.parse(line!.meta!)).toEqual({ kind: "EXTENSION", at: "2026-08-10", participants: 600 });
  }, 60_000);

  it("a head removes the department's and their own, never another's; two presses remove once; another college's is not found", async () => {
    const gone = { key: "iqac.refuseNoItem" };
    const [own, mine, others] = [await add("FDP", "ZZ Dept", 5, { departmentId: depts[0] }), await add("FDP", "ZZ Mine", 5, { createdByUserId: head.userId }), await add("FDP", "ZZ Civil", 5, { departmentId: depts[1] })];
    await iqac.removeActivity(as(head), own);
    await iqac.removeActivity(as(head), mine);
    expect(await refusalOf(iqac.removeActivity(as(head), others))).toMatchObject(gone);
    const twice = await Promise.allSettled([iqac.removeActivity(as(desk), others), iqac.removeActivity(as(desk), others)]);
    expect(twice.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await logged(school, "iqac.activity.remove")).filter((l) => l.targetId === others)).toHaveLength(1);
    const elsewhere = await person(await college("Neighbour"), "Neighbour", "IQAC");
    const still = await add("FDP", "ZZ Still", 5);
    expect(await refusalOf(iqac.removeActivity(as(elsewhere), still))).toMatchObject(gone);
    expect(await refusalOf(iqac.removeActivity(as(await person(school, "Principal", "PRINCIPAL")), still))).toMatchObject({ key: expect.stringMatching(/^(access|iqac)\./) });
    expect(await db.activity.count({ where: { id: still } })).toBe(1);
  }, 60_000);

  it("the page gives every activity a Remove that asks first, but one of the NSS unit, which goes on the unit's page", async () => {
    const unit = await add("NSS", "ZZ Unit's day", 10, { hours: 4 });
    expect(await refusalOf(iqac.removeActivity(as(desk), unit))).toMatchObject({ key: "iqac.refuseUnitActivity", status: 409 });
    const { items } = await iqac.listActivities(as(desk));
    const page = (canEdit: boolean) => draw(React.createElement(ActivityRegister, { t, back: "/iqac/registers", items, canEdit, staff: [], locale: "en" } as never));
    for (const a of items) expect(page(true).includes(`name="activityId" value="${a.id}"`), a.title).toBe(a.id !== unit);
    expect(page(false)).not.toContain('name="activityId"');
  }, 60_000);

  it("FIG-4: an award entered again with its agreement is two awards until the old line is removed, and the sentences say so", async () => {
    const awards = async () => (await gatherFacts(school, "2026-06-01", "2027-05-31", {})).facts.studentAwards;
    const old = await add("STUDENT_AWARD", "ZZ Gold", 1);
    await add("STUDENT_AWARD", "ZZ Gold", 1);
    expect(await awards()).toBe(2);
    await iqac.removeActivity(as(desk), old);
    expect(await awards()).toBe(1);
    for (const [d, word] of [[en, /line by line/], [hi, /हर प्रविष्टि के हिसाब से/], [mr, /नोंदीनुसार/]] as const) for (const s of [d.iqac.agreementsNotCounted, d.iqac.agreementsNotCountedOne, d.iqac.titleHint]) expect(s).toMatch(word);
  }, 60_000);

  it("FIG-6: the unit's officer removes 120 hours typed for 12, and a second line of one activity on one day is refused", async () => {
    const programmeId = (await db.programme.create({ data: { schoolId: school, departmentId: depts[0]!, code: "BA", name: "ZZ BA", level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } })).id;
    const schemeId = (await db.scheme.create({ data: { schoolId: school, programmeId, name: "ZZ BA", effectiveYear: 2024 }, select: { id: true } })).id;
    const s = await person(school, "Volunteer", "STUDENT");
    await db.studentProgramme.create({ data: { schoolId: school, studentMembershipId: s.membershipId, programmeId, schemeId, entryYear: 2025, semester: 3 } });
    await db.corpsEnrolment.create({ data: { schoolId: school, corps: "NSS", studentMembershipId: s.membershipId, unit: "ZZ Unit", enrolledOn: "2026-06-15" } });
    const day = (title: string, hours: number) => corps.addCorpsActivity(as(officer), "NSS", { title, at: "2026-09-05", hours, camp: false, participantMembershipIds: [s.membershipId] });
    const hours = async () => (await corps.corpsDesk(as(officer), "NSS")).enrolled.find((e) => e.studentMembershipId === s.membershipId)!.hours;
    const { id: wrong } = await day("ZZ River clean-up", 120);
    expect(await refusalOf(day("  zz river   clean-up ", 12))).toMatchObject({ key: "duties.corps.refuseSameActivity", status: 409 });
    expect(await hours()).toBe(120);
    who.ctx = as(officer) as never;
    const { CorpsPage } = await import("@/components/stream-records/corps-page");
    expect(draw(await CorpsPage({ corps: "NSS", back: "/duties/nss", searchParams: Promise.resolve({}) } as never))).toContain(`name="activityId" value="${wrong}"`);
    const { POST } = await import("@/app/api/v1/duties/nss/activities/[activityId]/remove/route");
    __resetCookies();
    __setHeaders({});
    await createSession(officer.userId, { schoolId: school, role: "ADMIN" });
    const press = () => POST(new Request("http://localhost/api", { method: "POST", headers: { Origin: "http://localhost" } }), { params: Promise.resolve({ activityId: wrong }) });
    expect((await press()).status).toBe(200);
    expect((await press()).status, "a second press").toBe(404);
    const { POST: takeOff } = await import("@/app/api/v1/iqac/activities/[activityId]/remove/route");
    const typo = await add("FDP", "ZZ By the door", 5);
    const answer = await takeOff(new Request("http://localhost/api", { method: "POST", headers: { Origin: "http://localhost" } }), { params: Promise.resolve({ activityId: typo }) });
    expect(answer.status).toBe(200);
    expect(((await answer.json()) as { items: { id: string }[] }).items.map((a) => a.id)).not.toContain(typo);
    expect(await hours()).toBe(0);
    expect(JSON.parse((await logged(school, "duties.corps.remove"))[0]!.meta!)).toEqual({ kind: "NSS", at: "2026-09-05", participants: 1, hours: 120 });
    // Two who press Record at one moment record it once.
    const both = await Promise.allSettled([day("ZZ River clean-up", 12), day("ZZ River clean-up", 12)]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await hours()).toBe(12);
    // Not another unit's, nor a line the quality cell wrote.
    const row = (await db.activity.findFirstOrThrow({ where: { schoolId: school, title: "ZZ River clean-up" } })).id;
    expect(await refusalOf(corps.removeCorpsActivity(as(officer), "NCC", row))).toMatchObject({ key: "iqac.refuseNoItem" });
    expect(await refusalOf(corps.removeCorpsActivity(as(officer), "NSS", await add("NSS", "ZZ By the cell", 9)))).toMatchObject({ key: "iqac.refuseNoItem" });
    expect(await refusalOf(corps.removeCorpsActivity(as(await person(school, "No duty", "FACULTY")), "NSS", row))).toMatchObject({ key: expect.not.stringMatching(/refuseNoItem/) });
  }, 60_000);
});

/* ---------------------------------------------------------------- FIG-9 */

it("FIG-9: the printed title and headings have a line height of their own, so that a second line does not lie on the first", () => {
  const src = readFileSync(new URL("../src/lib/iqac-pdf.tsx", import.meta.url), "utf8");
  for (const size of ["16", "11.5"]) expect(src.split("\n").find((l) => l.includes(`fontSize: ${size},`)) ?? "", `the ${size}-point style`).toMatch(/lineHeight: 1\.\d/);
});

/* --------------------------------------------------------------- FIG-10 */

describe("FIG-10: new minutes of a confidential committee ask before the old are deleted", () => {
  it("the two committees' form says that the old file goes and asks; the others keep their hint and do not ask", async () => {
    const school = await college("Committees");
    who.ctx = as(await person(school, "Office", "ADMIN")) as never;
    for (const kind of ["ICC", "ANTI_RAGGING", "GOVERNING_BODY"]) {
      const c = await db.committee.create({ data: { schoolId: school, kind, name: `ZZ ${kind}`, membersJson: "[]" }, select: { id: true } });
      await db.committeeMeeting.create({ data: { schoolId: school, committeeId: c.id, at: "2026-07-10", minutesFileId: `${randomUUID()}.pdf`, actionTaken: "ZZ" } });
    }
    const { default: Page } = await import("@/app/(app)/admin/committees/page");
    const html = draw(await Page({ searchParams: Promise.resolve({}) }));
    const c = await iqac.listCommittees(who.ctx);
    const form = (kind: string) => {
      const m = c.items.find((x) => x.kind === kind)!.meetings[0]!;
      const from = html.indexOf(m.minutesFileId!);
      return html.slice(from, html.indexOf("</form>", from));
    };
    // The office may be shut out of the internal committee's meetings; whichever it may write says it.
    const shown = c.items.filter((x) => x.canMinute && x.meetings.length);
    expect(shown.map((x) => x.kind)).toContain("ANTI_RAGGING");
    for (const x of shown) {
      const secret = x.kind === "ICC" || x.kind === "ANTI_RAGGING";
      expect(form(x.kind).includes(t("iqac.replaceMinutes")), x.kind).toBe(secret);
      expect(form(x.kind).split(t("iqac.keepMinutes")).length > 1, x.kind).toBe(true);
    }
  }, 60_000);

  it("the button asks only where a file is chosen, and a no sends nothing", async () => {
    const dom: Dom = await setUpDom("https://app.example.test/admin/committees");
    try {
      const { ConfirmSubmit } = await import("@/components/ui/confirm-submit");
      const asked: string[] = [];
      let sent = 0;
      let answer = false;
      dom.window.confirm = (q?: string) => (asked.push(q ?? ""), answer);
      const h = dom.React.createElement;
      const { host } = await dom.mount(h("form", { onSubmit: (e: { preventDefault(): void }) => (e.preventDefault(), (sent += 1)) }, h("input", { type: "file", name: "file" }), h(ConfirmSubmit, { confirm: "ZZ sure?", whenFile: "file" }, "Save")));
      const button = host.querySelector("button")!;
      await dom.click(button);
      expect([asked.length, sent], "no file chosen").toEqual([0, 1]);
      Object.defineProperty(host.querySelector("input")!, "value", { get: () => "C:\\fakepath\\minutes.pdf" });
      await dom.click(button);
      expect([asked, sent], "a file, answered no").toEqual([["ZZ sure?"], 1]);
      answer = true;
      await dom.click(button);
      expect([asked.length, sent], "a file, answered yes").toEqual([2, 2]);
    } finally {
      await dom.unmountAll();
      vi.unstubAllGlobals();
      (globalThis as { React?: typeof React }).React = React;
    }
  }, 60_000);
});

/* --------------------------------------------------------------- FIG-11 */

describe("FIG-11: a paper's number is no telephone", () => {
  it("a number with its year stays on the public paper, and every way of writing a telephone is still held back", async () => {
    const school = await college("Numbers");
    const stays = ["1234-2010", "Reg. No. 1234-2010", "123456 – 2019", "(56789-2021)", "MAH/1234/2010", "2024-2026"];
    const goes = ["98765 43210", "98765-43210", "987654-2010", "0223456-2010", "022-2345-2010", "020 2345-2010", "+91 1234-2010", "Phone 2345-2010", "९८७६५ ४३२१०", "२६५६-७८९०", "2656-2080"];
    await db.committee.create({ data: { schoolId: school, kind: "GOVERNING_BODY", name: "ZZ Body", membersJson: JSON.stringify([...stays, ...goes].map((role, n) => ({ name: `ZZ Member ${String.fromCharCode(65 + n)}`, role }))) } });
    const doc = JSON.stringify((await disclosureDocument(school, 2026)).document);
    for (const [n, role] of [...stays, ...goes].entries()) expect(doc.includes(`ZZ Member ${String.fromCharCode(65 + n)} (${role})`), role).toBe(n < stays.length);
    // Held back whole: no figure of a telephone is left beside the name.
    for (const [n, role] of goes.entries()) expect(doc, role).toMatch(new RegExp(`ZZ Member ${String.fromCharCode(65 + stays.length + n)}(?![^;"]*[0-9०-९]{3})`));
  }, 60_000);
});

/* --------------------------------------------------------------- FIG-12 */

describe("FIG-12: a figure is shown in the band it is scored in", () => {
  it("2.9967 papers a teacher is shown as 2.997 beside its score, not as the 3 that would give one more", () => {
    const list = (Object.keys(NAAC_FRAMEWORKS) as NaacListCode[]).find((f) => evaluate("PAPERS_PER_TEACHER_ONCE", { papers: 900, teachersOnce: 300 }, f).score !== evaluate("PAPERS_PER_TEACHER_ONCE", { papers: 899, teachersOnce: 300 }, f).score)!;
    expect(list).toBeDefined();
    expect(evaluate("PAPERS_PER_TEACHER_ONCE", { papers: 899, teachersOnce: 300 }, list).value).toBe(2.997);
    expect(evaluate("PAPERS_PER_TEACHER_ONCE", { papers: 900, teachersOnce: 300 }, list).value).toBe(3);
    expect(evaluate("PAPERS_PER_TEACHER_ONCE", { papers: 700, teachersOnce: 300 }, list).value, "away from an edge two decimals are enough").toBe(2.33);
  });

  it("on every list, the score of the figure shown is the score given", () => {
    let near = 0;
    for (const [code, fw] of Object.entries(NAAC_FRAMEWORKS) as [NaacListCode, (typeof NAAC_FRAMEWORKS)[NaacListCode]][]) {
      for (const formula of new Set(fw.metrics.flatMap((m) => (m.formula ? [m.formula as NaacFormulaId] : [])))) {
        const scale = scaleOf(formula, code);
        if (scale.type !== "bands" && scale.type !== "steps") continue;
        const edges = scale.type === "bands" ? scale.bands.map(([min]) => min) : scale.steps.flatMap((s) => [s.from, s.over, s.to, s.under].filter((x): x is number => x !== undefined));
        for (const edge of edges) {
          for (const off of [-0.0001, 0.0001]) {
            for (const [a, b] of [[Math.round((edge + off) * 1e6), 1e6], [Math.round((edge + off) * 1e4), 1e6]] as const) {
              const facts = { papers: a, books: a, bookChapters: a, studentsLatest: a, seats: a, teachersOnce: b, fullTimeTeachers: b, teachersLatest: b, mentors: b };
              const e = evaluate(formula, facts as never, code);
              // Nought itself is said in words beside its score ("less than 0.01").
              if (!e.value) continue;
              near += 1;
              expect(scoreOf(scale, e.value), `${code} ${formula} ${a}/${b} shown as ${e.value}`).toBe(e.score);
            }
          }
        }
      }
    }
    expect(near).toBeGreaterThan(20);
  });
});
