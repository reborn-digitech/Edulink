/**
 * A college student's and a guardian's money, scholarships, studio and home, as a reader found them on 23 December 2026:
 * FAM-1, FAM-3, FAM-7, FAM-10, FAM-14, FAM-17 and FAM-21 at the server and on the web's pages. The phone's half stands in
 * apps/mobile/test/screens/gap-vfamily.test.tsx and apps/mobile/test/lib/gap-vfamily-links.test.tsx.
 *
 * One ZZ college and one ZZ school of its own, made through the owner connection and removed by their ids in afterAll.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { familyFeesSchema, familyParentOverviewSchema, studentLedgerSchema } from "@edulink/contracts";
import type { ActiveContext } from "@/lib/session";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { feesFamilyRead } from "@/lib/api-reads/fees";
import { parentOverview, studentOverview } from "@/lib/api-reads/family";
import { myLedger } from "@/lib/college-fees";
import { saveStudioSubmission } from "@/lib/studio";
import { missingWords } from "@/components/college-office/parts";
import { ToastProvider } from "@/components/ui/toast";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";

const state = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, back: () => undefined, prefetch: () => undefined }) }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<typeof import("@/lib/tenancy")>()), requireParent: async () => state.ctx, requireRole: async () => state.ctx }));

import ParentFeesPage from "@/app/(app)/parent/fees/page";
import ParentMoneyPage from "@/app/(app)/parent/money/page";
import StudentMoneyPage from "@/app/(app)/student/money/page";

(globalThis as { React?: typeof React }).React = React;
vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const TODAY = todayKey("Asia/Kolkata");
const day = (offset: number) => new Date(`${addDaysToKey(TODAY, offset)}T00:00:00Z`);
const schools: string[] = [];
const users: string[] = [];
type Student = { id: string; m: string; name: string; ctx: ActiveContext };
let college = "";
let bare = "";
let adult: Student;
let minor: Student;
let undated: Student;
let bareStudent: Student;
let pupil: Student;
let lone: ActiveContext;
let both: ActiveContext;
let ofMinor: ActiveContext;

const ctxOf = (id: string, name: string, role: string, schoolId: string | null, membershipId: string | null): ActiveContext =>
  ({ sessionId: `zz-gap-vfamily-${STAMP}`, membershipId, schoolId, role, user: { id, name, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } } }) as unknown as ActiveContext;

async function person(name: string, data: { birthdate?: Date; isMinor?: boolean } = {}): Promise<{ id: string; name: string }> {
  const u = await db.user.create({ data: { name: `ZZ Gap vfamily ${name}`, email: `zz-gap-vfamily-${users.length}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false, ...data }, select: { id: true, name: true } });
  users.push(u.id);
  return u;
}
async function student(schoolId: string, name: string, data: { birthdate?: Date; isMinor?: boolean } = {}, gradeLevel: string | null = null): Promise<Student> {
  const u = await person(name, data);
  const m = (await db.membership.create({ data: { userId: u.id, schoolId, role: "STUDENT", status: "ACTIVE", gradeLevel }, select: { id: true } })).id;
  return { id: u.id, m, name: u.name, ctx: ctxOf(u.id, u.name, "STUDENT", schoolId, m) };
}
async function place(tag: string, kind: string, extra: { feeUpiId?: string; feeUpiPayee?: string } = {}): Promise<string> {
  const id = (await db.school.create({ data: { name: `ZZ Gap vfamily ${tag} ${STAMP}`, slug: `zz-gap-vfamily-${tag.toLowerCase()}-${STAMP}`, code: `ZF${tag[0]}${SUFFIX}`, contactEmail: `zz-gap-vfamily-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true, ...(kind === "COLLEGE" ? { streamsJson: JSON.stringify(["ARCHITECTURE"]) } : {}), ...extra }, select: { id: true } })).id;
  schools.push(id);
  if (kind === "COLLEGE") await db.schoolModule.createMany({ data: ["ACADEMICS", "SCHOLARSHIPS"].map((module) => ({ schoolId: id, module })) });
  return id;
}
async function guardian(name: string, ...of: { s: Student; schoolId: string }[]): Promise<ActiveContext> {
  const u = await person(name);
  for (const x of of) await db.guardianship.create({ data: { parentUserId: u.id, studentMembershipId: x.s.m, studentSchoolId: x.schoolId, status: "ACTIVE", relation: "PARENT" } });
  return ctxOf(u.id, u.name, "PARENT", null, null);
}
const draw = async (ctx: ActiveContext, page: () => Promise<React.ReactNode>): Promise<string> => {
  state.ctx = ctx;
  return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await page()))).replaceAll("&#x27;", "'");
};

beforeAll(async () => {
  college = await place("College", "COLLEGE", { feeUpiId: "zzvfamily@upi", feeUpiPayee: "ZZ Gap" });
  bare = await place("Bare", "COLLEGE");
  const school = await place("School", "SCHOOL");
  const year = (await db.academicYear.create({ data: { schoolId: college, name: "ZZ 2026–27", startDate: day(-150), endDate: day(210), isCurrent: true }, select: { id: true } })).id;
  adult = await student(college, "Omkar", { birthdate: new Date("2004-01-10T00:00:00Z") });
  undated = await student(college, "Undated");
  minor = await student(college, "Ishaan", { birthdate: day(-365 * 17), isMinor: true }, "11");
  bareStudent = await student(bare, "Bare", { birthdate: new Date("2004-01-10T00:00:00Z") });
  pupil = await student(school, "Pupil", { birthdate: day(-365 * 12), isMinor: true }, "7");
  const cls = (await db.class.create({ data: { schoolId: college, name: "ZZ FY BSc Physics A", joinCode: `ZF${SUFFIX}` }, select: { id: true } })).id;
  await db.enrollment.create({ data: { schoolId: college, classId: cls, studentMembershipId: minor.m } });
  await db.feeDemand.create({ data: { schoolId: college, studentMembershipId: undated.m, academicYearId: year, label: "ZZ Term 1", dueDate: day(20), grossPaise: 7_700_000, netPaise: 7_700_000, linesJson: "[]" } });
  lone = await guardian("Lone", { s: adult, schoolId: college });
  both = await guardian("Both", { s: adult, schoolId: college }, { s: pupil, schoolId: school });
  ofMinor = await guardian("OfMinor", { s: minor, schoolId: college });
});

afterAll(async () => {
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.notification.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("FAM-1: an adult child who has not shared their money", () => {
  it("is named to the guardian by the door, and nothing else of theirs is in the answer", async () => {
    const answer = familyFeesSchema.parse(await feesFamilyRead(lone));
    expect(answer).toMatchObject({ children: [], child: null, notShared: [{ studentMembershipId: adult.m, name: adult.name }] });
    const two = familyFeesSchema.parse(await feesFamilyRead(both));
    expect(two.child?.studentMembershipId).toBe(pupil.m);
    expect(two.notShared).toEqual([{ studentMembershipId: adult.m, name: adult.name }]);
    // Shared, or no such child: the answer is as it was, with no field more.
    expect(await feesFamilyRead(ofMinor)).not.toHaveProperty("notShared");
    await expect(feesFamilyRead(lone, adult.m)).rejects.toMatchObject({ key: "consent.refuseNotGranted" });
  });

  it("is named on the web's fees page, which leaves the other child within reach", async () => {
    const words = t("familyGaps.notSharedBody", { name: adult.name });
    const alone = await draw(lone, () => ParentFeesPage({ searchParams: Promise.resolve({}) }));
    expect(alone).toContain(words);
    expect(alone).not.toContain(t("fees.parentNoChild"));
    const first = await draw(both, () => ParentFeesPage({ searchParams: Promise.resolve({}) }));
    expect(first).toContain(words);
    expect(first).toContain(pupil.name);
    const asked = await draw(both, () => ParentFeesPage({ searchParams: Promise.resolve({ child: adult.m }) }));
    expect(asked).toContain(words);
    expect(asked).toContain(`/parent/fees?child=${pupil.m}`);
    const nobody = await draw(ctxOf((await person("Nobody")).id, "ZZ", "PARENT", null, null), () => ParentFeesPage({ searchParams: Promise.resolve({}) }));
    expect(nobody).toContain(t("fees.parentNoChild"));
  });

  it("is named on the guardian's money page", async () => {
    expect(await draw(lone, () => ParentMoneyPage({ searchParams: Promise.resolve({}) }))).toContain(t("familyGaps.notSharedBody", { name: adult.name }));
  });
});

describe("FAM-3: a studio submission with neither a note nor a file", () => {
  let studio = "";
  const send = (over: object) => saveStudioSubmission(adult.ctx, studio, { stage: "FINAL_SUBMISSION", note: "", fileId: null, submit: true, ...over });
  const rows = () => db.studioSubmission.findMany({ where: { studioId: studio }, select: { state: true, note: true } });
  beforeAll(async () => {
    const dept = (await db.department.create({ data: { schoolId: college, code: "ARCH", name: "ZZ Architecture" }, select: { id: true } })).id;
    const prog = (await db.programme.create({ data: { schoolId: college, departmentId: dept, code: "BARCH", name: "ZZ BArch", level: "UG", durationYears: 5, intake: 40, regulator: "COA", stream: "ARCHITECTURE" }, select: { id: true } })).id;
    const scheme = (await db.scheme.create({ data: { schoolId: college, programmeId: prog, name: "ZZ scheme", effectiveYear: 2025 }, select: { id: true } })).id;
    const course = (await db.course.create({ data: { schoolId: college, schemeId: scheme, code: "AR101", name: "ZZ Design", semester: 1, creditsL: 2, creditsP: 3 }, select: { id: true } })).id;
    const teacher = await person("Teacher");
    const teacherM = (await db.membership.create({ data: { userId: teacher.id, schoolId: college, role: "FACULTY", status: "ACTIVE" }, select: { id: true } })).id;
    const term = (await db.academicTerm.create({ data: { schoolId: college, name: "ZZ term", academicYear: "2026–27", startsOn: addDaysToKey(TODAY, -40), endsOn: addDaysToKey(TODAY, 60), registrationOpensOn: addDaysToKey(TODAY, -50), registrationClosesOn: addDaysToKey(TODAY, -30) }, select: { id: true } })).id;
    const offering = (await db.courseOffering.create({ data: { schoolId: college, termId: term, courseId: course, facultyMembershipId: teacherM, lectureHours: 2, practicalHours: 6 }, select: { id: true } })).id;
    await db.courseRegistration.create({ data: { schoolId: college, studentMembershipId: adult.m, offeringId: offering, termId: term, kind: "CORE", byUserId: teacher.id } });
    studio = (await db.studio.create({ data: { schoolId: college, offeringId: offering, termId: term, title: "ZZ Reading room", coordinatorMembershipId: teacherM, maxMarks: 100, briefIssuedOn: addDaysToKey(TODAY, -30), finalOn: addDaysToKey(TODAY, 20) }, select: { id: true } })).id;
  });

  it("is refused by name and leaves no row; a draft may still be blank, and a note alone is enough", async () => {
    await expect(send({})).rejects.toMatchObject({ key: "duties.studio.refuseEmpty", status: 422 });
    expect(await rows()).toEqual([]);
    expect(await send({ submit: false })).toMatchObject({ state: "DRAFT" });
    await expect(send({ note: "  " })).rejects.toMatchObject({ key: "duties.studio.refuseEmpty" });
    expect(await send({ note: "ZZ plans" })).toMatchObject({ state: "SUBMITTED" });
    // Once sent, it is not emptied by a later save either.
    await expect(send({ submit: false })).rejects.toMatchObject({ key: "duties.studio.refuseEmpty" });
    expect(await rows()).toEqual([{ state: "SUBMITTED", note: "ZZ plans" }]);
  });
});

describe("the money page: FAM-7, FAM-17, FAM-21", () => {
  it("FAM-7: a student with no birth date is told about paying alone, under the figures they see", async () => {
    const html = await draw(undated.ctx, () => StudentMoneyPage());
    expect(html).toContain("77,000");
    expect(html).toContain(t("collegeOffice.moneyNoBirthdate"));
    expect(html).not.toContain("you can see your fees here");
  });

  it("FAM-17: with no fee year set nothing stands where the year would", async () => {
    const html = await draw(bareStudent.ctx, () => StudentMoneyPage());
    expect(html).toContain(t("collegeOffice.moneyEmpty"));
    expect(html).not.toContain("—, term by term");
  });

  it("FAM-21: the ledger's door says whether the college is paid from home", async () => {
    expect(studentLedgerSchema.parse(await myLedger(undated.ctx)).payFromHome).toBe(true);
    expect(studentLedgerSchema.parse(await myLedger(ofMinor, minor.m)).payFromHome).toBe(true);
    expect(studentLedgerSchema.parse(await myLedger(bareStudent.ctx)).payFromHome).toBe(false);
  });
});

describe("FAM-10: what is not on record for a scheme", () => {
  it("speaks of a lower share only for a fact that lowers it", () => {
    expect(missingWords(t, ["category"])).toBe("The category is not on record; the fee group is used until the office records it.");
    expect(missingWords(t, ["income"])).toBe("Not on record: family income. The lower share is used until the office records it.");
    expect(missingWords(t, ["category", "income"])).toBe(`${missingWords(t, ["category"])} ${missingWords(t, ["income"])}`);
  });
});

describe("FAM-14: the line under a college student's name", () => {
  it("is the division their own home names; a pupil's answer keeps the grade and gains nothing", async () => {
    const child = familyParentOverviewSchema.parse(await parentOverview(ofMinor, minor.m)).child;
    expect(child.className).toBe("ZZ FY BSc Physics A");
    expect(child.className).toBe((await studentOverview(minor.ctx as Parameters<typeof studentOverview>[0])).className);
    const other = (await parentOverview(both, pupil.m)).child;
    expect(other).toMatchObject({ gradeLevel: "7" });
    expect(other).not.toHaveProperty("className");
  });
});
