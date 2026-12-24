import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { attainmentForOffering } from "@/lib/academics-coursefile";
import { hodHome } from "@/lib/academics-homes";
import { principalCollege } from "@/lib/college-principal";
import { councilDocument } from "@/lib/council-filings";
import { examAnalytics, passRateByOffering, resultsForDepartment } from "@/lib/exam-cell-marks";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";

(globalThis as { React?: typeof React }).React = React;
/** Who the pages and the form actions read as signed in. */
const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));

/** A page's text: its async parts awaited, the rest drawn by React, the tags taken out. */
async function settled(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(React.Children.toArray(node).map(settled));
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return node;
  if (typeof node.type === "function" && node.type.constructor.name === "AsyncFunction") return settled(await (node.type as (p: unknown) => Promise<React.ReactNode>)(node.props));
  return node.props.children === undefined ? node : { ...node, props: { ...node.props, children: await settled(node.props.children) } };
}
async function textOf(page: React.ReactNode): Promise<string> {
  const drawn = React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await settled(page)));
  return renderToStaticMarkup(drawn).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
}
const t = translator("en");

/**
 * NBA-02 and NBA-09 (22 December 2026): a course outcome's level counts the
 * final examination at the share the college sets and says what it is made
 * of; pass rates count the students who sat a paper at their first attempt,
 * the best students are those who passed everything, and the first-year index
 * is the accreditation report's own rule.
 */
const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const TODAY = todayKey("Asia/Kolkata");
const RULES = { minPercentPerCourse: 40, atktLimit: 1, totalCredits: 120, internalMax: 30, externalMax: 70, minTermCredits: 0, maxTermCredits: 30 };

const id: Record<string, string> = {};
const users: string[] = [];
const students: string[] = [];

async function person(who: string, role: string): Promise<{ userId: string; membershipId: string }> {
  const user = await db.user.create({ data: { name: `ZZ Gap outcomes ${who}`, email: `zz-gap-outcomes-${who}-${STAMP}@test.invalid` }, select: { id: true } });
  users.push(user.id);
  const member = await db.membership.create({ data: { userId: user.id, schoolId: id.college!, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZGO${who}${SUFFIX}` } : {}) }, select: { id: true } });
  return { userId: user.id, membershipId: member.id };
}
const course = async (code: string, semester: number, outcomes = [{ code: "CO1", text: "ZZ explain the idea" }]) =>
  (await db.course.create({ data: { schoolId: id.college!, schemeId: id.scheme!, code, name: `ZZ ${code}`, semester, creditsL: 3, outcomes: JSON.stringify(outcomes) }, select: { id: true } })).id;
const term = async (name: string, startsOn: string, endsOn: string) =>
  (await db.academicTerm.create({ data: { schoolId: id.college!, name, academicYear: "2026-27", startsOn, endsOn, registrationOpensOn: startsOn, registrationClosesOn: startsOn }, select: { id: true } })).id;
const offering = async (termId: string, courseId: string, registered: string[]) => {
  const o = await db.courseOffering.create({ data: { schoolId: id.college!, termId, courseId, facultyMembershipId: id.faculty! }, select: { id: true } });
  await db.courseRegistration.createMany({ data: registered.map((studentMembershipId) => ({ schoolId: id.college!, termId, offeringId: o.id, studentMembershipId, kind: "CORE", status: "REGISTERED" })) });
  return o.id;
};

type CourseRow = { student: string; courseId: string; external: number | null; status?: string; kind?: string };
type TermRow = { student: string; sgpa: number | null; status: string };
/** A session with one published run, its rows as the exam cell's run writes them. */
async function published(name: string, termId: string, kind: string, courses: CourseRow[], terms: TermRow[]): Promise<string> {
  const s = await db.examSession.create({ data: { schoolId: id.college!, name: `ZZ Gap outcomes ${name} ${STAMP}`, kind, termId, status: "PUBLISHED" }, select: { id: true } });
  const run = await db.resultRun.create({ data: { schoolId: id.college!, sessionId: s.id, number: 1, status: "PUBLISHED", publishedAt: new Date(), computedByUserId: users[0]! }, select: { id: true } });
  await db.courseResult.createMany({
    data: courses.map((r) => {
      const status = r.status ?? (r.external === null ? "ABSENT" : "PASS");
      return { schoolId: id.college!, runId: run.id, studentMembershipId: r.student, courseId: r.courseId, creditsTenths: 30, internalMilli: 20_000, externalMilli: r.external === null ? null : r.external * 1000, totalMilli: 20_000 + (r.external ?? 0) * 1000, maxMilli: 100_000, grade: status === "PASS" ? "A" : status === "ABSENT" ? "AB" : "F", pointsTenths: status === "PASS" ? 80 : 0, status, kind: r.kind ?? "REGULAR" };
    }),
  });
  await db.termResult.createMany({ data: terms.map((r) => ({ schoolId: id.college!, runId: run.id, termId, studentMembershipId: r.student, sgpaHundredths: r.sgpa === null ? null : Math.round(r.sgpa * 100), creditsAttemptedTenths: 30, creditsEarnedTenths: r.status === "PASS" ? 30 : 0, status: r.status })) });
  return s.id;
}
const signedIn = (name: "principal" | "admin" | "faculty" | "hod", role: string): ActiveContext =>
  ({ sessionId: "test-session", membershipId: id[name]!, schoolId: id.college!, role, user: { id: id[`${name}User`]!, name: `ZZ Gap outcomes ${name}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", locale: "en", channels: { push: true, email: true } } } }) as unknown as ActiveContext;
const principal = () => signedIn("principal", "PRINCIPAL");
const saveRules = (attainment?: Record<string, number | null>) => db.scheme.update({ where: { id: id.scheme! }, data: { passingRules: JSON.stringify(attainment ? { ...RULES, attainment } : RULES) } });
const SHARE = { finalPercent: 70, targetPercent: 60, level3: 70, level2: 60, level1: 50, surveyPercent: 20 };

beforeAll(async () => {
  id.college = (await db.school.create({ data: { name: `ZZ Gap outcomes ${STAMP}`, slug: `zz-gap-outcomes-${STAMP}`, code: `ZGO${SUFFIX}`, contactEmail: `zz-gap-outcomes-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE" }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "EXAMS"].map((module) => ({ schoolId: id.college!, module })) });
  const p = await person("principal", "PRINCIPAL");
  id.principal = p.membershipId;
  id.principalUser = p.userId;
  const a = await person("admin", "ADMIN");
  id.admin = a.membershipId;
  id.adminUser = a.userId;
  const f = await person("faculty", "FACULTY");
  id.faculty = f.membershipId;
  id.facultyUser = f.userId;
  for (let n = 1; n <= 20; n += 1) students.push((await person(`s${n}`, "STUDENT")).membershipId);
  id.dept = (await db.department.create({ data: { schoolId: id.college, code: "MECH", name: "ZZ Mechanical" }, select: { id: true } })).id;
  id.programme = (await db.programme.create({ data: { schoolId: id.college, departmentId: id.dept, code: "BEM", name: "ZZ BE Mech", level: "UG", durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
  id.scheme = (await db.scheme.create({ data: { schoolId: id.college, programmeId: id.programme, name: "ZZ BE 2024", effectiveYear: 2024, passingRules: JSON.stringify(RULES) }, select: { id: true } })).id;
  await db.programmeOutcome.create({ data: { schoolId: id.college, programmeId: id.programme, code: "PO1", text: "ZZ engineering knowledge" } });
  // The seats as they stand today: every student has moved up to the third semester.
  await db.studentProgramme.createMany({ data: students.map((studentMembershipId) => ({ schoolId: id.college!, studentMembershipId, programmeId: id.programme!, schemeId: id.scheme!, entryYear: 2025, semester: 3 })) });
  id.now = await term("ZZ Now", addDaysToKey(TODAY, -60), addDaysToKey(TODAY, 60));
}, 120_000);

afterAll(async () => {
  if (id.college) {
    await db.auditLog.deleteMany({ where: { schoolId: id.college } });
    await db.school.deleteMany({ where: { id: id.college } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("NBA-02: a course outcome's level", () => {
  beforeAll(async () => {
    // The entry's example: of 20 students 15 reach 60 per cent in the internal tests and 8 in the final examination.
    // The course sorts last, behind 25 others of the term.
    id.c1 = await course("ZZZ101", 3, [{ code: "CO1", text: "ZZ explain the idea" }, { code: "CO2", text: "ZZ apply the idea" }]);
    await db.courseOutcomeMap.create({ data: { schoolId: id.college!, courseId: id.c1, coCode: "CO1", poCode: "PO1", level: 3 } });
    id.o1 = await offering(id.now!, id.c1, students);
    const k = await db.internalComponent.create({ data: { schoolId: id.college!, offeringId: id.o1, name: "ZZ Test", kind: "UNIT_TEST", maxMarks: 20, weight: 30, coCodes: JSON.stringify(["CO1", "CO2"]) }, select: { id: true } });
    await db.internalMark.createMany({ data: students.map((studentMembershipId, n) => ({ schoolId: id.college!, componentId: k.id, studentMembershipId, marksTenths: n < 15 ? 120 : 100, enteredByUserId: users[0]! })) });
    for (let n = 1; n <= 25; n += 1) await offering(id.now!, await course(`AAA${100 + n}`, 3), []);
  }, 120_000);

  it("counts as before while the college has set no share for the final examination, and says so", async () => {
    await saveRules();
    const a = await attainmentForOffering(id.o1!);
    expect(a.cos[0]).toMatchObject({ code: "CO1", assessed: 20, reached: 15, direct: 3, level: 3 });
    expect(a.basis).toBe("UNSET");
  });

  it("keeps the internal level, and says the final examination waits, until its result is published", async () => {
    await saveRules(SHARE);
    const a = await attainmentForOffering(id.o1!);
    expect(a.basis).toBe("WAITING");
    expect(a.cos[0]).toMatchObject({ direct: 3, final: null, level: 3 });
  });

  it("weighs 15 of 20 in the internal tests and 8 of 20 in the final examination at 30 to 70 as 0.9", async () => {
    await saveRules(SHARE);
    id.session = await published(
      "final",
      id.now!,
      "REGULAR",
      students.map((student, n) => ({ student, courseId: id.c1!, external: n < 8 ? 42 : 41 })),
      students.map((student) => ({ student, sgpa: 7, status: "PASS" })),
    );
    // An old paper sat in a supplementary session is not the course's examination.
    await published("resit", id.now!, "SUPPLEMENTARY", students.map((student) => ({ student, courseId: id.c1!, external: 70, kind: "BACKLOG" })), []);
    const a = await attainmentForOffering(id.o1!);
    expect(a.cos[0]!.level).toBe(0.9);
    expect(a.cos[0]).toMatchObject({ direct: 3, final: 0, finalAssessed: 20, finalReached: 8 });
    expect(a.basis).toBe("BOTH");
    expect(a.pos).toEqual([{ code: "PO1", attainment: 0.9 }]);
  });

  it("does not count a student absent from the final examination as one who sat it", async () => {
    await saveRules(SHARE);
    await db.courseResult.updateMany({ where: { schoolId: id.college!, courseId: id.c1!, kind: "REGULAR", studentMembershipId: { in: students.slice(12) } }, data: { externalMilli: null, status: "ABSENT" } });
    // Eight of the twelve who sat it: 66.7 per cent, level 2.
    expect((await attainmentForOffering(id.o1!)).cos[0]).toMatchObject({ finalAssessed: 12, finalReached: 8, final: 2, level: 2.3 });
    await db.courseResult.updateMany({ where: { schoolId: id.college!, courseId: id.c1!, kind: "REGULAR", studentMembershipId: { in: students.slice(12) } }, data: { externalMilli: 41_000, status: "PASS" } });
  });

  it("counts the final examination only for the outcomes the paper's question list tests", async () => {
    await saveRules(SHARE);
    const s = await db.examSchedule.create({ data: { schoolId: id.college!, sessionId: id.session!, courseId: id.c1!, courseCode: "ZZZ101", courseName: "ZZ", at: new Date() }, select: { id: true } });
    const paper = await db.questionPaper.create({ data: { schoolId: id.college!, sessionId: id.session!, scheduleId: s.id, setterMembershipId: id.faculty!, status: "MODERATED", coMapJson: JSON.stringify([{ question: "1", co: "CO1", marks: 70 }]), assignedByUserId: users[0]! }, select: { id: true } });
    const a = await attainmentForOffering(id.o1!);
    expect(a.cos.map((c) => [c.code, c.final, c.level])).toEqual([["CO1", 0, 0.9], ["CO2", null, 3]]);
    await db.questionPaper.delete({ where: { id: paper.id } });
  });

  it("counts a paper cancelled for unfair means as sat and not reached, though the published row keeps its marks", async () => {
    await saveRules(SHARE);
    const s = await db.examSchedule.findFirstOrThrow({ where: { sessionId: id.session!, courseId: id.c1! }, select: { id: true } });
    const m = await db.malpractice.create({ data: { schoolId: id.college!, sessionId: id.session!, scheduleId: s.id, studentMembershipId: students[0]!, note: "ZZ", reportedByUserId: users[0]!, decision: "CANCEL_PAPER" }, select: { id: true } });
    const row = { runId_studentMembershipId_courseId: { runId: (await db.resultRun.findFirstOrThrow({ where: { sessionId: id.session! }, select: { id: true } })).id, studentMembershipId: students[0]!, courseId: id.c1! } };
    await db.courseResult.update({ where: row, data: { status: "FAIL" } });
    const a = await attainmentForOffering(id.o1!);
    await db.courseResult.update({ where: row, data: { status: "PASS" } });
    await db.malpractice.delete({ where: { id: m.id } });
    expect(a.cos[0]).toMatchObject({ finalAssessed: 20, finalReached: 7 });
  });

  it("does not say a published final result is waited for where the course has no outcomes recorded", async () => {
    await saveRules(SHARE);
    const { outcomes } = await db.course.findUniqueOrThrow({ where: { id: id.c1! }, select: { outcomes: true } });
    await db.course.update({ where: { id: id.c1! }, data: { outcomes: "[]" } });
    const a = await attainmentForOffering(id.o1!);
    await db.course.update({ where: { id: id.c1! }, data: { outcomes } });
    expect(a).toMatchObject({ cos: [], basis: "BOTH" });
  });

  it("names the course feedback's share on the principal's page and in the report where a survey is in the level", async () => {
    await saveRules(SHARE);
    const survey = await db.survey.create({ data: { schoolId: id.college!, kind: "COURSE_FEEDBACK", title: "ZZ Gap outcomes survey", offeringId: id.o1!, opensOn: addDaysToKey(TODAY, -9), closesOn: addDaysToKey(TODAY, -2) }, select: { id: true } });
    await db.surveyResponse.createMany({ data: students.map((_, n) => ({ schoolId: id.college!, surveyId: survey.id, respondentHash: `zz-gap-outcomes-${STAMP}-${n}`, answersJson: JSON.stringify({ OUTCOMES: 4 }) })) });
    const { default: PrincipalPage } = await import("@/app/(app)/principal/college/page");
    who.ctx = principal();
    const head = await textOf(await PrincipalPage());
    const now = await db.academicTerm.findUniqueOrThrow({ where: { id: id.now! }, select: { startsOn: true } });
    const doc = (await councilDocument(id.college!, "NBA_SAR", Number(now.startsOn.slice(0, 4)) - (now.startsOn.slice(5) < "06-01" ? 1 : 0), id.dept!, { snapshot: "live" })).document;
    await db.survey.delete({ where: { id: survey.id } });
    // 0.9 by the marks and 3 by the survey, at 80 to 20.
    expect(head).toContain(`ZZZ101 PO1 1.32 · ${t("collegeHub.attainmentMadeBOTH", { internal: 30, final: 70 })} · 20% of the level from the course feedback`);
    expect(doc.sections.flatMap((x) => x.table?.rows ?? []).find((r) => r[0] === "ZZZ101")).toContain("Internal marks 30%, final examination 70%; 20% of the level from the exit survey");
  }, 60_000);

  it("follows the target and the levels the college set", async () => {
    await saveRules({ ...SHARE, finalPercent: null, targetPercent: 50, level3: 80, level2: 75, level1: 40 });
    expect((await attainmentForOffering(id.o1!)).cos[0]).toMatchObject({ reached: 20, level: 3 });
    await saveRules({ ...SHARE, finalPercent: null, level3: 80, level2: 75, level1: 40 });
    expect((await attainmentForOffering(id.o1!)).cos[0]).toMatchObject({ reached: 15, level: 2 });
  });

  it("is set by the college's office on the scheme, beside its pass rules, and a later save of those rules keeps it", async () => {
    await saveRules();
    const { readAttainmentRules, readPassingRules, saveAttainmentRules, saveScheme } = await import("@/lib/academics");
    const stored = async () => (await db.scheme.findUniqueOrThrow({ where: { id: id.scheme! }, select: { passingRules: true } })).passingRules;
    await expect(saveAttainmentRules(principal(), id.scheme!, SHARE)).rejects.toMatchObject({ key: expect.any(String) });
    await expect(saveAttainmentRules(signedIn("admin", "ADMIN"), id.scheme!, { ...SHARE, level2: 70 })).rejects.toMatchObject({ key: "academics.refuseAttainmentLevels" });
    expect(readAttainmentRules(await stored()).finalPercent).toBeNull();
    await saveAttainmentRules(signedIn("admin", "ADMIN"), id.scheme!, SHARE);
    expect(JSON.parse(await stored())).toEqual({ ...RULES, attainment: SHARE });
    expect((await attainmentForOffering(id.o1!)).cos[0]!.level).toBe(0.9);
    const TABLE = [{ grade: "A", points: 8, minPercent: 40 }, { grade: "F", points: 0, minPercent: 0 }];
    await db.scheme.update({ where: { id: id.scheme! }, data: { gradingTable: JSON.stringify(TABLE) } });
    await saveScheme(signedIn("admin", "ADMIN"), { id: id.scheme!, programmeId: id.programme!, name: "ZZ BE 2024", effectiveYear: 2024, gradingTable: TABLE, passingRules: { ...RULES, totalCredits: 124 } });
    // A result is out under this scheme, so its credits may still change and what it grades by may not.
    expect(readPassingRules(await stored())).toEqual({ ...RULES, totalCredits: 124, attainment: SHARE });
    // A save that names neither the internal part's own minimum nor the attainment figures, as an installed phone's, keeps both.
    await db.scheme.update({ where: { id: id.scheme! }, data: { passingRules: JSON.stringify({ ...RULES, minInternalPercent: 35, attainment: SHARE }) } });
    await saveScheme(signedIn("admin", "ADMIN"), { id: id.scheme!, programmeId: id.programme!, name: "ZZ BE 2024", effectiveYear: 2024, gradingTable: TABLE, passingRules: RULES });
    expect(readPassingRules(await stored())).toEqual({ ...RULES, minInternalPercent: 35, attainment: SHARE });
  });

  it("is listed for the principal for every course of the term, with what it is made of", async () => {
    await saveRules(SHARE);
    const c = await principalCollege(principal());
    expect(c.results.attainment).toHaveLength(26);
    expect(c.results.attainment.find((a) => a.code === "ZZZ101")).toMatchObject({ basis: "BOTH", rules: { finalPercent: 70 } });
  });

  it("is printed in the accreditation report with what it is made of", async () => {
    await saveRules(SHARE);
    const now = await db.academicTerm.findUniqueOrThrow({ where: { id: id.now! }, select: { startsOn: true } });
    const year = Number(now.startsOn.slice(0, 4)) - (now.startsOn.slice(5) < "06-01" ? 1 : 0);
    const doc = (await councilDocument(id.college!, "NBA_SAR", year, id.dept!, { snapshot: "live" })).document;
    const section = doc.sections.find((s) => s.table?.rows.some((r) => r[0] === "ZZZ101"))!;
    const at = section.table!.head.indexOf("Made of");
    const of = (code: string) => section.table!.rows.find((r) => r[0] === code)![at];
    expect(of("ZZZ101")).toBe("Internal marks 30%, final examination 70%");
    // The printed page's wide column stays the list of programme outcomes.
    expect([section.table!.wide!].flat().map((i) => section.table!.head[i])).toEqual(["PO attainment"]);
    expect(of("AAA101")).toBe("Internal marks; the final examination's result is not published");
    await saveRules();
    const unset = (await councilDocument(id.college!, "NBA_SAR", year, id.dept!, { snapshot: "live" })).document;
    expect(unset.sections.flatMap((s) => s.table?.rows ?? []).find((r) => r[0] === "ZZZ101")![at]).toBe("Internal marks; the final examination is not counted");
  });

  it("says what the level is made of on the course page and the principal's page, before and after the office sets the share in the form", async () => {
    await saveRules();
    const { default: OfferingPage } = await import("@/app/(app)/faculty/offerings/[offeringId]/page");
    const { default: PrincipalPage } = await import("@/app/(app)/principal/college/page");
    const { default: ProgrammesPage } = await import("@/app/(app)/admin/academics/programmes/page");
    const { saveAttainmentRulesAction } = await import("@/app/(app)/admin/academics/actions");
    const course = async () => {
      who.ctx = signedIn("faculty", "FACULTY");
      return textOf(await OfferingPage({ params: Promise.resolve({ offeringId: id.o1! }), searchParams: Promise.resolve({}) }));
    };
    const office = async () => {
      who.ctx = signedIn("admin", "ADMIN");
      return textOf(await ProgrammesPage({ searchParams: Promise.resolve({}) }));
    };
    const save = async (finalPercent: string) => {
      who.ctx = signedIn("admin", "ADMIN");
      const form = new FormData();
      for (const [k, v] of Object.entries({ id: id.scheme!, ...SHARE, finalPercent })) form.set(k, String(v));
      expect((await saveAttainmentRulesAction(FORM_IDLE, form)).ok).toBe(true);
    };

    const before = await course();
    expect(before).toContain(t("academics.attainmentUNSET"));
    expect(before).toContain(t("academics.attainmentSelf"));
    expect(await office()).toContain(t("academics.attainmentRulesNoFinal"));

    await save("70");
    const after = await course();
    expect(after).toContain(t("academics.attainmentBOTH", { internal: 30, final: 70 }));
    expect(after).toContain(`0 (${t("academics.reachedOf", { reached: 8, assessed: 20 })})`);
    expect(await office()).toContain(t("academics.attainmentRulesFinal", { final: 70, internal: 30 }));
    who.ctx = principal();
    const head = await textOf(await PrincipalPage());
    expect(head).toContain(`ZZZ101 PO1 0.9 · ${t("collegeHub.attainmentMadeBOTH", { internal: 30, final: 70 })}`);
    expect(head).toContain(t("collegeHub.attainmentNote"));

    // An emptied share is not nought: the final examination is again one the college has set no share for.
    await save("");
    expect(await course()).toContain(t("academics.attainmentUNSET"));
  }, 120_000);
});

describe("NBA-09: pass rates, the best students and the first-year index", () => {
  it("takes the first-year index of ten, eight of them passed with a mean of 7.5 and two failed with 4.0, as 7.5 by 0.8, 6.0", async () => {
    const t = await term("ZZ Clean", "2024-07-01", "2024-11-30");
    // Whether a student went on is said by the year's last semester, so the papers are the second's (24 December 2026).
    const c = await course("FYC101", 2);
    const ten = students.slice(0, 10);
    await published("clean", t, "REGULAR", ten.map((student, n) => ({ student, courseId: c, external: n < 8 ? 50 : 10, status: n < 8 ? "PASS" : "FAIL" })), ten.map((student, n) => ({ student, sgpa: n < 8 ? 7.5 : 4, status: n < 8 ? "PASS" : "FAIL" })));
    await db.studentProgramme.updateMany({ where: { schoolId: id.college!, studentMembershipId: { in: ten } }, data: { semester: 1 } });
    const { firstYear } = await examAnalytics(principal(), t);
    await db.studentProgramme.updateMany({ where: { schoolId: id.college!, studentMembershipId: { in: ten } }, data: { semester: 3 } });
    expect(firstYear.api).toBe(6);
  });

  it("leaves out who stayed away or sat an old paper, and keeps who has since moved up", async () => {
    id.first = await term("ZZ First", "2025-07-01", "2025-11-30");
    const c = await course("FYA101", 2);
    await published(
      "first year",
      id.first,
      "REGULAR",
      [
        ...students.slice(0, 10).map((student, n) => ({ student, courseId: c, external: n < 8 ? 50 : 10, status: n < 8 ? "PASS" : "FAIL" })),
        // One who stayed away from every paper has not appeared, and one who sat this paper again is not in the first year.
        { student: students[10]!, courseId: c, external: null },
        { student: students[11]!, courseId: c, external: 60, kind: "BACKLOG" },
      ],
      [...students.slice(0, 10).map((student, n) => ({ student, sgpa: n < 8 ? 7.5 : 4, status: n < 8 ? "PASS" : "FAIL" })), { student: students[10]!, sgpa: 0, status: "FAIL" }, { student: students[11]!, sgpa: 9, status: "PASS" }],
    );
    const a = await examAnalytics(principal(), id.first);
    expect(a.firstYear).toEqual({ appeared: 10, wentOn: 8, meanSgpa: 7.5, api: 6, successRatePercent: 80 });
    expect(a.trend.find((x) => x.sessionName.includes("first year"))).toMatchObject({ appeared: 10, passRatePercent: 80 });
  });

  it("counts a paper's first-time students who sat it, by course, teacher and department", async () => {
    id.second = await term("ZZ Second", "2025-12-01", "2026-05-31");
    const [x, y] = [await course("SYA201", 3), await course("SYB201", 3)];
    const [s0, s1, s2, s3, s4, s5] = students as [string, string, string, string, string, string];
    const ox = await offering(id.second, x, [s0, s1, s2, s3, s4]);
    const oy = await offering(id.second, y, [s0, s1, s2, s3]);
    await published(
      "second",
      id.second,
      "REGULAR",
      [
        ...[s0, s1, s2].map((student) => ({ student, courseId: x, external: 50 })),
        { student: s3, courseId: x, external: null },
        // An old paper, sat again and failed.
        { student: s4, courseId: x, external: 10, status: "FAIL", kind: "BACKLOG" },
        { student: s5, courseId: x, external: 65, kind: "BACKLOG" },
        ...[s0, s1, s3].map((student) => ({ student, courseId: y, external: 50 })),
        { student: s2, courseId: y, external: 10, status: "ATKT" },
      ],
      [
        { student: s0, sgpa: 8, status: "PASS" },
        { student: s1, sgpa: 7, status: "PASS" },
        { student: s2, sgpa: 8.5, status: "ATKT" },
        { student: s3, sgpa: 4, status: "ATKT" },
        { student: s4, sgpa: 0, status: "ATKT" },
        // One old paper alone, sat in the regular session.
        { student: s5, sgpa: 9.5, status: "PASS" },
      ],
    );
    await published("second again", id.second, "SUPPLEMENTARY", [{ student: s2, courseId: y, external: 68, kind: "BACKLOG" }], [{ student: s2, sgpa: 10, status: "PASS" }]);

    const byOffering = await passRateByOffering(id.college!, id.second);
    expect(byOffering.find((r) => r.offeringId === ox)).toMatchObject({ appeared: 3, passed: 3, passRatePercent: 100 });
    expect(byOffering.find((r) => r.offeringId === oy)).toMatchObject({ appeared: 4, passed: 3, passRatePercent: 75 });

    expect(await resultsForDepartment(id.college!, id.dept!, id.second)).toMatchObject({ appeared: 7, passed: 6 });

    const a = await examAnalytics(principal(), id.second);
    expect(a.byCourse.map((r) => [r.label, r.appeared, r.passed])).toEqual([["SYA201", 3, 3], ["SYB201", 4, 3]]);
    expect(a.byFaculty).toMatchObject([{ appeared: 7, passed: 6 }]);
    // None of them is in the first year of study: the index is the academic year's, whichever of its terms is read.
    expect(a.firstYear).toEqual({ appeared: 10, wentOn: 8, meanSgpa: 7.5, api: 6, successRatePercent: 80 });
  });

  it("lists as best only those who passed everything in the regular session, each once", async () => {
    const dept = await resultsForDepartment(id.college!, id.dept!, id.second!);
    expect(dept.toppers.map((t) => t.sgpa)).toEqual([8, 7]);
    expect(dept.toppers.map((t) => t.studentMembershipId)).toEqual(students.slice(0, 2));
  });

  it("keeps the last regular session's figures before the principal and the HOD when a supplementary session of another term is published after it", async () => {
    const summer = await term("ZZ Summer", "2026-06-01", "2026-06-20");
    const c = await db.course.findFirstOrThrow({ where: { schoolId: id.college!, code: "SYB201" }, select: { id: true } });
    const hod = await person("hod", "HOD");
    id.hod = hod.membershipId;
    id.hodUser = hod.userId;
    await db.department.update({ where: { id: id.dept! }, data: { hodMembershipId: hod.membershipId } });
    await published("summer", summer, "SUPPLEMENTARY", [{ student: students[2]!, courseId: c.id, external: 68, kind: "BACKLOG" }], [{ student: students[2]!, sgpa: 10, status: "PASS" }]);
    const p = await principalCollege(principal());
    expect(p.results.termName).toBe("ZZ Second");
    expect(p.results.byDepartment[0]).toMatchObject({ appeared: 7, passed: 6 });
    expect((await hodHome(signedIn("hod", "HOD"))).results).toMatchObject({ termName: "ZZ Second", appeared: 7, passed: 6 });
  });
});
