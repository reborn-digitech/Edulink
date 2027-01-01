/**
 * THE NATIONAL SURVEY'S OTHER BLOCKS (gaps of the college side, 24 December 2026):
 *
 *   RANK-04  the AISHE sheet lacked final-year results by category and sex, placement by sex with its average and median,
 *            hostels, the NCC and the NSS, foreign students and the digital questions, ran none of the form's own checks
 *            and showed nowhere which block is complete
 *   RANK-13  and research, internships, partner industry and foreign collaborations
 *
 * Scratch ZZ colleges of this suite's own, removed by the ids collected here. The clock stands at 24 December 2026, while
 * the survey of 2025-26 is open.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { AISHE_BLOCKS, AISHE_QUESTIONS, aisheAnswersSaveSchema, WORKSHEET_KINDS, type AisheAnswers, type AisheSurvey } from "@edulink/contracts";
import SurveyPage from "@/app/(app)/iqac/documents/survey/page";
import { saveForeignCollaborationsAction, saveForeignStudentsAction, saveIndustryPartnersAction, saveSurveyAnswersAction } from "@/app/(app)/iqac/documents/survey-actions";
import { GET, POST } from "@/app/api/v1/iqac/survey-answers/route";
import { FilingCards } from "@/components/iqac/filing-cards";
import { ToastProvider } from "@/components/ui/toast";
import { aisheSurvey, saveAisheAnswers } from "@/lib/aishe-answers";
import { councilOverview } from "@/lib/council-filings";
import { FORM_IDLE } from "@/lib/form-state";
import { I18nProvider } from "@/lib/i18n";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { buildFiling } from "@/lib/iqac-filings";
import { createSession, type ActiveContext } from "@/lib/session";
import { LOCALE_COOKIE } from "@/lib/i18n/locales";
import { __resetCookies, __setCookie, __setHeaders } from "./stubs/next-headers";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const t = translator("en", "COLLEGE");
const schools: string[] = [];
const users: string[] = [];
const companies: string[] = [];
const zid = () => `zzgsv${randomUUID().replaceAll("-", "")}`;
type Who = { user: string; membership: string };
type College = { id: string; dept: string; iqac: Who; admin: Who; principal: Who; faculty: Who };

const ctx = (c: College, role: "IQAC" | "ADMIN" | "PRINCIPAL" | "FACULTY" = "IQAC"): ActiveContext => {
  const p = c[role.toLowerCase() as "iqac"];
  return { sessionId: "zz", membershipId: p.membership, schoolId: c.id, role, user: { id: p.user, name: "ZZ Gap survey", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } } } as ActiveContext;
};
async function people(schoolId: string, role: string, count: number, leftOn?: string): Promise<Who[]> {
  const rows = Array.from({ length: count }, () => ({ user: zid(), membership: zid() }));
  await db.user.createMany({ data: rows.map((r) => ({ id: r.user, name: "ZZ Gap survey person", email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId, role, status: "ACTIVE", leftAt: leftOn ? new Date(`${leftOn}T06:00:00Z`) : null })) });
  return rows;
}
async function college(name: string, kind = "COLLEGE", modules = ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT", "HOSTEL"]): Promise<College> {
  const n = schools.length + 1;
  const { id } = await db.school.create({ data: { name: `ZZ Gap Survey ${name} ${STAMP}`, slug: `zz-gap-survey-${n}-${STAMP}`, code: `ZGSV${n}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-survey-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true, streamsJson: JSON.stringify(kind === "SCHOOL" ? [] : ["ENGINEERING"]) }, select: { id: true } });
  schools.push(id);
  await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: id, module })) });
  const dept = (await db.department.create({ data: { schoolId: id, code: "ZZD", name: "ZZ Survey department" }, select: { id: true } })).id;
  const [iqac, admin, principal, faculty] = await Promise.all(["IQAC", "ADMIN", "PRINCIPAL", "FACULTY"].map(async (role) => (await people(id, role, 1))[0]!));
  return { id, dept, iqac: iqac!, admin: admin!, principal: principal!, faculty: faculty! };
}
async function programme(c: College, code: string, level: string, durationYears: number, intake: number) {
  const id = (await db.programme.create({ data: { schoolId: c.id, departmentId: c.dept, code, name: `ZZ ${code}`, level, durationYears, intake, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
  return { id, scheme: (await db.scheme.create({ data: { schoolId: c.id, programmeId: id, name: `ZZ scheme ${code}`, effectiveYear: 2020 }, select: { id: true } })).id };
}
/** Students of one entry year, their sex and category given one by one: "M GENERAL". */
async function students(c: College, p: { id: string; scheme: string }, entryYear: number, yearOfStudy: number, facts: readonly string[], graduatedOn?: string): Promise<string[]> {
  const rows = await people(c.id, "STUDENT", facts.length, graduatedOn);
  await db.pupilRecord.createMany({ data: rows.map((r, i) => ({ schoolId: c.id, studentMembershipId: r.membership, gender: facts[i]!.split(" ")[0] || null, category: facts[i]!.split(" ")[1] ?? null, yearOfEntry: entryYear })) });
  await db.studentProgramme.createMany({ data: rows.map((r) => ({ schoolId: c.id, studentMembershipId: r.membership, programmeId: p.id, schemeId: p.scheme, entryYear, yearOfStudy })) });
  await db.programmeEnrolment.createMany({ data: rows.map((r) => ({ schoolId: c.id, studentMembershipId: r.membership, programmeId: p.id, yearOfEntry: entryYear, category: "OPEN", quota: "CAP", status: graduatedOn ? "COMPLETED" : "ACTIVE" })) });
  return rows.map((r) => r.membership);
}
const times = (n: number, fact: string) => Array.from({ length: n }, () => fact);
const block = (v: AisheSurvey, code: (typeof AISHE_BLOCKS)[number]) => v.blocks.find((b) => b.code === code)!;
const said = (v: AisheSurvey, code: (typeof AISHE_BLOCKS)[number]) => block(v, code).lines.map((l) => [l.field, l.fact, l.value].join(" | "));
const lacks = (v: AisheSurvey, code: (typeof AISHE_BLOCKS)[number]) => block(v, code).missing.map((m) => m.text);
const refused = async (p: Promise<unknown>) => p.then(() => "went through", (e: { key?: string }) => e.key ?? String(e));
const save = (c: College, input: object, role: "IQAC" | "ADMIN" | "PRINCIPAL" = "IQAC") => saveAisheAnswers(ctx(c, role), aisheAnswersSaveSchema.parse({ year: 2025, ...input }));
const audits = (c: College) => db.auditLog.findMany({ where: { schoolId: c.id, action: "iqac.survey.answers" }, orderBy: { createdAt: "asc" } });

let full: College;
let empty: College;
let typed: College;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T06:00:00Z") });
  full = await college("Full");
  empty = await college("Empty");
  typed = await college("Typed");
  const be = await programme(full, "ZZBE", "UG", 4, 20);
  const mba = await programme(full, "ZZMBA", "PG", 2, 20);
  await programme(full, "ZZNEW", "UG", 4, 30);
  // First taught in the year after the survey's.
  await db.programme.update({ where: { id: (await programme(full, "ZZNEXT", "UG", 4, 30)).id }, data: { startYear: 2026 } });
  // The first years of 2025-26: 23 on 20 seats (more than 10 per cent over), and 22 on 20 (exactly 10).
  const first = await students(full, be, 2025, 2, [...times(12, "M GENERAL"), ...times(11, "F SC")]);
  await students(full, mba, 2025, 2, [...times(21, "M GENERAL"), "F"]);
  // The batch that finished in 2025: five sat the last semester, one of whom failed a paper.
  const old = await students(full, be, 2021, 4, ["M GENERAL", "M OBC", "M SC", "F GENERAL", "F EWS"], "2025-07-10");
  const course = (await db.course.create({ data: { schoolId: full.id, schemeId: be.scheme, code: "ZZ801", name: "ZZ last paper", semester: 8, creditsL: 4 }, select: { id: true } })).id;
  const term = (await db.academicTerm.create({ data: { schoolId: full.id, name: "ZZ Even 2024", academicYear: "2024-25", startsOn: "2025-01-01", endsOn: "2025-05-31", registrationOpensOn: "2024-12-01", registrationClosesOn: "2024-12-15" }, select: { id: true } })).id;
  const session = (await db.examSession.create({ data: { schoolId: full.id, name: "ZZ May 2025", kind: "REGULAR", termId: term, status: "PUBLISHED" }, select: { id: true } })).id;
  const run = (await db.resultRun.create({ data: { schoolId: full.id, sessionId: session, number: 1, status: "PUBLISHED", computedByUserId: full.admin.user, publishedAt: new Date("2025-06-25T06:00:00Z"), summaryJson: "{}" }, select: { id: true } })).id;
  await db.courseResult.createMany({ data: old.map((s, i) => ({ schoolId: full.id, runId: run, studentMembershipId: s, courseId: course, creditsTenths: 40, totalMilli: 50_000, maxMilli: 100_000, grade: "X", pointsTenths: 50, status: i === 1 ? "ATKT" : "PASS", kind: "REGULAR" })) });
  await db.termResult.createMany({ data: old.map((s, i) => ({ schoolId: full.id, runId: run, termId: term, studentMembershipId: s, sgpaHundredths: 500, creditsAttemptedTenths: 40, creditsEarnedTenths: 40, status: i === 1 ? "ATKT" : "PASS" })) });
  // The batch of 2026: three of four placed; the fourth refused a job and has an internship alone.
  const batch = await students(full, be, 2022, 4, ["M GENERAL", "F GENERAL", "F SC", "M SC"], "2026-07-10");
  const company = (await db.company.create({ data: { name: `ZZ Gap Survey Company ${STAMP}`, identifier: `ZZGSV${STAMP}`, pointOfContact: "ZZ" }, select: { id: true } })).id;
  companies.push(company);
  const drive = async (title: string) => (await db.drive.create({ data: { schoolId: full.id, companyId: company, kind: "ON_CAMPUS", title, packageMinRupees: 0, packageMaxRupees: 0, createdByUserId: full.admin.user }, select: { id: true } })).id;
  const [campus, second] = [await drive("ZZ drive one"), await drive("ZZ drive two")];
  const offer = (driveId: string, s: string, packageRupees: number, on: string, extra: object = {}) => ({ schoolId: full.id, driveId, studentMembershipId: s, packageRupees, kind: "JOB", byUserId: full.admin.user, createdAt: new Date(`${on}T06:00:00Z`), ...extra });
  await db.offer.createMany({ data: [offer(campus, batch[0]!, 600_000, "2026-06-10"), offer(campus, batch[1]!, 400_000, "2025-09-10"), offer(campus, batch[2]!, 1_100_000, "2025-09-10"), offer(second, batch[2]!, 500_000, "2025-10-10"), offer(campus, batch[3]!, 900_000, "2025-09-10", { declinedAt: new Date("2025-09-12T06:00:00Z") }), offer(second, batch[3]!, 0, "2025-10-10", { kind: "INTERNSHIP" })] });
  const internship = (s: string, fromKey: string, toKey: string, status: string) => ({ schoolId: full.id, studentMembershipId: s, companyName: "ZZ Works", kind: "INDUSTRY", fromKey, toKey, hours: 100, windowSemester: 8, supervisorName: "ZZ", status });
  await db.internship.createMany({ data: [
    internship(batch[0]!, "2026-01-05", "2026-06-04", "EVALUATED"), internship(batch[1]!, "2026-01-05", "2026-06-04", "CREDITED"), internship(batch[1]!, "2025-06-01", "2025-06-10", "EVALUATED"),
    internship(batch[2]!, "2026-01-05", "2026-06-04", "APPROVED"), internship(batch[3]!, "2026-01-05", "2026-06-04", "REFUSED"), internship(batch[3]!, "2025-05-31", "2025-07-01", "EVALUATED"), internship(batch[3]!, "2026-06-01", "2026-07-01", "EVALUATED"),
  ] });
  // Two hostels on 31 December 2025: one resident stays, one gives the bed up that day, one comes in February.
  const boys = (await db.hostel.create({ data: { schoolId: full.id, name: "ZZ Boys", kind: "BOYS", capacity: 100 }, select: { id: true } })).id;
  await db.hostel.create({ data: { schoolId: full.id, name: "ZZ Girls", kind: "GIRLS" } });
  const room = (await db.hostelRoom.create({ data: { schoolId: full.id, hostelId: boys, number: "1", beds: 3 }, select: { id: true } })).id;
  const bed = (s: string, n: number, fromDate: string, toDate: string | null) => ({ schoolId: full.id, membershipId: s, roomId: room, bed: n, fromDate, toDate, status: toDate ? "ENDED" : "ACTIVE", allottedByUserId: full.admin.user });
  await db.hostelAllotment.createMany({ data: [bed(first[0]!, 1, "2025-07-01", null), bed(first[1]!, 2, "2025-07-01", "2025-12-31"), bed(first[2]!, 3, "2026-02-01", null)] });
  // The NSS: two of the year, one who left the unit on its first day and one on the day before it, a graduate of 2025 whose leaving was written in July, and one enrolled after the year.
  const nss = (s: string, enrolledOn: string, leftOn: string | null = null) => ({ schoolId: full.id, corps: "NSS", studentMembershipId: s, enrolledOn, leftOn });
  await db.corpsEnrolment.createMany({ data: [nss(first[0]!, "2025-08-01"), nss(batch[0]!, "2023-08-01", "2025-06-01"), nss(batch[1]!, "2024-08-01"), nss(old[0]!, "2022-08-01"), nss(first[3]!, "2026-06-01"), nss(batch[2]!, "2023-08-01", "2025-05-31")] });
  const item = (kind: string, year: number, extra: object = {}) => ({ schoolId: full.id, kind, title: `ZZ ${kind}`, year, ...extra });
  await db.researchItem.createMany({ data: [item("PUBLICATION", 2025), item("PUBLICATION", 2025), item("PUBLICATION", 2025, { retractedOn: "2026-03-01" }), item("PUBLICATION", 2024), item("PATENT", 2025), item("MOU", 2022), item("MOU", 2023, { endsOn: "2025-12-01" }), item("MOU", 2023, { endsOn: "2025-05-31" }), item("MOU", 2026)] });
}, 180_000);

afterAll(async () => {
  vi.useRealTimers();
  if (users.length) await db.session.deleteMany({ where: { userId: { in: users } } });
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (companies.length) await db.company.deleteMany({ where: { id: { in: companies } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("RANK-04: the blocks the records can fill", () => {
  let v: AisheSurvey;
  beforeAll(async () => { v = await aisheSurvey(ctx(full)); }, 60_000);

  it("is of the last year that is over, which the survey now open is for", () => {
    expect(v.year).toBe(2025);
    expect(v.blocks.map((b) => b.code)).toEqual([...AISHE_BLOCKS]);
  });
  it("prints the final-year results of the session before, by category and sex", () => {
    const lines = said(v, "RESULTS");
    expect(lines).toContain("Appeared in the final year | 2024-25, ZZBE, General: Male / Female / Transgender / Gender not on record / Total | 1 / 1 / 0 / 0 / 2");
    expect(lines).toContain("Appeared in the final year | 2024-25, All programmes, All categories: Male / Female / Transgender / Gender not on record / Total | 3 / 2 / 0 / 0 / 5");
    // The one who failed a paper appeared and did not pass.
    expect(lines).toContain("Passed the final year | 2024-25, All programmes, All categories: Male / Female / Transgender / Gender not on record / Total | 2 / 2 / 0 / 0 / 4");
    expect(lines.some((l) => l.startsWith("Appeared") && l.includes("OBC"))).toBe(true);
    expect(lines.some((l) => l.startsWith("Passed") && l.includes("OBC"))).toBe(false);
    expect(lacks(v, "RESULTS")).toEqual([]);
  });
  it("names a programme whose final year has no result here, and prints the results programme by programme", async () => {
    const c = await college("Two programmes");
    const [ba, ma] = [await programme(c, "ZZBA", "UG", 3, 20), await programme(c, "ZZMA", "PG", 2, 20)];
    const ended = { ZZBA: await students(c, ba, 2022, 3, ["M GENERAL", "F SC"], "2025-07-10"), ZZMA: await students(c, ma, 2023, 2, ["F GENERAL"], "2025-07-10") };
    const term = (await db.academicTerm.create({ data: { schoolId: c.id, name: "ZZ Even 2024", academicYear: "2024-25", startsOn: "2025-01-01", endsOn: "2025-05-31", registrationOpensOn: "2024-12-01", registrationClosesOn: "2024-12-15" }, select: { id: true } })).id;
    const publish = async (p: { scheme: string }, code: "ZZBA" | "ZZMA", semester: number) => {
      const course = (await db.course.create({ data: { schoolId: c.id, schemeId: p.scheme, code, name: "ZZ last paper", semester, creditsL: 4 }, select: { id: true } })).id;
      const session = (await db.examSession.create({ data: { schoolId: c.id, name: `ZZ ${code}`, kind: "REGULAR", termId: term, status: "PUBLISHED" }, select: { id: true } })).id;
      const run = (await db.resultRun.create({ data: { schoolId: c.id, sessionId: session, number: 1, status: "PUBLISHED", computedByUserId: c.admin.user, publishedAt: new Date("2025-06-25T06:00:00Z"), summaryJson: "{}" }, select: { id: true } })).id;
      await db.courseResult.createMany({ data: ended[code].map((s) => ({ schoolId: c.id, runId: run, studentMembershipId: s, courseId: course, creditsTenths: 40, totalMilli: 50_000, maxMilli: 100_000, grade: "X", pointsTenths: 50, status: "PASS", kind: "REGULAR" })) });
      await db.termResult.createMany({ data: ended[code].map((s) => ({ schoolId: c.id, runId: run, termId: term, studentMembershipId: s, sgpaHundredths: 500, creditsAttemptedTenths: 40, creditsEarnedTenths: 40, status: "PASS" })) });
    };
    await publish(ba, "ZZBA", 6);
    expect(lacks(await aisheSurvey(ctx(c)), "RESULTS")).toEqual(["No final-year result of 2024-25 is published here for ZZMA, which had final-year students. The totals are without them."]);
    await publish(ma, "ZZMA", 4);
    const both = await aisheSurvey(ctx(c));
    expect(lacks(both, "RESULTS")).toEqual([]);
    for (const [of, figures] of [["ZZBA", "1 / 1 / 0 / 0 / 2"], ["ZZMA", "0 / 1 / 0 / 0 / 1"], ["All programmes", "1 / 2 / 0 / 0 / 3"]]) expect(said(both, "RESULTS")).toContain(`Passed the final year | 2024-25, ${of}, All categories: Male / Female / Transgender / Gender not on record / Total | ${figures}`);
  });
  it("prints the placed of the batch of 2026 by sex, with the average and the median of the best offers", () => {
    const lines = said(v, "PLACEMENT").join("\n");
    expect(lines).toMatch(/Placed \| Batch 2026 .*Total \| 1 \/ 2 \/ 0 \/ 0 \/ 3/);
    expect(lines).toMatch(/Average yearly salary of those placed \(INR\) \| Batch 2026 .*\| 700000/);
    expect(lines).toMatch(/Median salary \(INR\) \| Batch 2026 .*\| 600000/);
    expect(lacks(v, "PLACEMENT").join(" ")).toContain("has not published the figures of the batch of 2026");
  });
  it("counts the internships that began in the year by level, length and sex, and who had a job offer after one", () => {
    const lines = said(v, "INTERNS");
    expect(lines).toContain("UG, 5 months | Interns: Male / Female / Transgender / Gender not on record / Total | 1 / 1 / 0 / 0 / 2");
    // The offer of September came before the internship.
    expect(lines).toContain("UG, 5 months | Of them with a job offer after it: Male / Female / Transgender / Gender not on record / Total | 1 / 0 / 0 / 0 / 1");
    expect(lines).toContain("UG, less than half a month | Interns: Male / Female / Transgender / Gender not on record / Total | 0 / 1 / 0 / 0 / 1");
    expect(lines).toContain("Interns of the year, each counted once |  | 2");
    expect(lacks(v, "INTERNS")).toContain("Internships of the year whose report is not yet judged, and which are not counted: 1.");
  });
  it("prints each hostel with who lived there on 31 December", () => {
    const lines = said(v, "HOSTELS");
    expect(lines).toContain("ZZ Boys | Who lives there / Capacity as recorded today / Residents on 31 December 2025 | Boys / 100 / 1");
    expect(lines).toContain("ZZ Girls | Who lives there / Capacity as recorded today / Residents on 31 December 2025 | Girls / Not recorded in the platform / 0");
    expect(lacks(v, "HOSTELS")).toEqual(["ZZ Girls: its capacity is not on record."]);
  });
  it("counts the NSS of the year, and asks about the NCC that has no roll", () => {
    expect(said(v, "CORPS")).toEqual(["Is there an NCC unit? |  | Not answered", "Is there an NSS unit? |  | Yes", "Students in the NSS | Male / Female / Transgender / Gender not on record / Total | 2 / 1 / 0 / 0 / 3"]);
    expect(lacks(v, "CORPS")).toEqual(["Questions not answered: 1."]);
  });
  it("names the students whose category is not on record", () => {
    expect(lacks(v, "ENROLMENT")).toEqual(["Students with no category on their record: 1. The office fills it on the student's record."]);
  });
  it("runs the form's checks: 23 on 20 seats is too many, 22 is exactly 10 per cent over, and nobody enrolled is named", () => {
    expect(v.warnings.map((w) => w.text)).toEqual([
      "ZZBE ZZ ZZBE: first-year students 23, approved intake 20. That is more than 10 per cent over the intake.",
      "ZZNEW ZZ ZZNEW: nobody is enrolled. The form accepts that only for a programme marked as having no enrolment.",
    ]);
  });
  it("RANK-13: counts the register's items of the year, without one taken back, and the agreements that ran in it", () => {
    const lines = said(v, "RESEARCH");
    expect(lines).toContain("Research publications | Research register, year 2025 | 2");
    expect(lines).toContain("Patents | Research register, year 2025 | 1");
    expect(lines).toContain("Agreements in force in the year, of every kind | 2025-26 | 2");
  });
  it("the sheet has them after its own lines, with the blocks still incomplete, the checks and what is left out", async () => {
    const { body } = await buildFiling(full.id, "AISHE", 2025, null);
    const at = (text: string) => { const n = body.indexOf(text); expect(n, text).toBeGreaterThan(-1); return n; };
    expect(at("Programmes and intake,")).toBeLessThan(at("NCC and NSS,"));
    at('Internships,"Interns of the year, each counted once",,2');
    at("Still incomplete,Hostels,,ZZ Girls: its capacity is not on record.");
    at("Blocks complete,Final-year results");
    at("The form's own checks,");
    at('Not in this sheet,,"Fill in on the portal: disability and religious minority counts');
    // Built again from the same rows it says the same.
    expect((await buildFiling(full.id, "AISHE", 2025, null)).body).toBe(body);
  });
  it("a year of which nothing is on record says so, and never prints a zero for it", async () => {
    const past = await aisheSurvey(ctx(full), 2019);
    expect(said(past, "RESULTS")).toEqual(["Appeared in the final year | 2018-19 | Not recorded in the platform"]);
    expect(said(past, "HOSTELS")[1]).toContain("Boys / 100 / Not recorded in the platform");
    expect(lacks(past, "PLACEMENT")).toContain("No placement figures are kept here for the batch of 2020.");
  });
});

describe("RANK-13: what the college types once a year", () => {
  it("is kept question by question, printed on the sheet, and written to the log without a name in it", async () => {
    await save(typed, { policy: { rfid: "NO", digitalPayment: "YES", swayam: "YES", swayamStudents: "42" } });
    const v0 = await save(typed, { policy: { erp: "YES" } }, "ADMIN");
    expect(v0.answers.policy).toEqual({ rfid: "NO", digitalPayment: "YES", swayam: "YES", swayamStudents: "42", erp: "YES" });
    // With no RFID its three questions are not asked, and the digital library's answer is still open.
    expect(said(v0, "DIGITAL")).toHaveLength(4);
    expect(lacks(v0, "DIGITAL")).toEqual(["Questions not answered: 1."]);
    const v1 = await save(typed, { listsVersion: v0.listsVersion, industryPartners: [{ name: "ZZ Partner Mills", since: 2019, programme: "B.Voc" }], foreignCollaborations: [{ name: "ZZ Foreign University", country: "DE", area: "Robotics", students: 4 }], foreignStudents: [{ country: "NP", men: 3, women: 2 }] });
    expect(said(v1, "FOREIGN_STUDENTS")).toEqual(["Are foreign students enrolled? |  | Yes", "Nepal | Male / Female / Total | 3 / 2 / 5"]);
    expect(lacks(v1, "FOREIGN_STUDENTS")).toEqual([]);
    const { body } = await buildFiling(typed.id, "AISHE", 2025, null);
    for (const text of ["Partner industry: ZZ Partner Mills", "Germany / Robotics / 4", "How many students are enrolled through SWAYAM?,,42"]) expect(body).toContain(text);
    // Another year has its own.
    expect((await aisheSurvey(ctx(typed), 2024)).answers).toEqual({});
    const log = await audits(typed);
    expect(log.map((l) => JSON.parse(l.meta) as object)).toEqual([{ year: 2025, lists: [], questions: ["rfid", "digitalPayment", "swayam", "swayamStudents"] }, { year: 2025, lists: [], questions: ["erp"] }, { year: 2025, lists: ["industryPartners", "foreignCollaborations", "foreignStudents"], questions: [] }]);
    expect(JSON.stringify(log)).not.toContain("Mills");
  });
  it("pressed twice changes nothing the second time, and an empty answer takes one back", async () => {
    const before = (await audits(typed)).length;
    await save(typed, { policy: { erp: "YES" } });
    expect((await audits(typed)).length).toBe(before);
    expect((await save(typed, { policy: { erp: "" } })).answers.policy).not.toHaveProperty("erp");
  });
  it("a list read before somebody else saved it is refused, and the same list again is not", async () => {
    const read = await aisheSurvey(ctx(typed));
    await save(typed, { listsVersion: read.listsVersion, foreignStudents: [{ country: "NP", men: 3, women: 2 }, { country: "BT", men: 1, women: 0 }] });
    expect(await refused(save(typed, { listsVersion: read.listsVersion, foreignStudents: [] }))).toBe("aisheSurvey.refuseChanged");
    expect(await refused(save(typed, { listsVersion: read.listsVersion, foreignStudents: [{ country: "NP", men: 3, women: 2 }, { country: "BT", men: 1, women: 0 }] }))).toBe("went through");
    expect((await aisheSurvey(ctx(typed))).answers.foreignStudents).toHaveLength(2);
  });
  it("two people answering different questions at once both keep their answer", async () => {
    await Promise.all([save(typed, { policy: { nirf: "YES" } }), save(typed, { policy: { electives: "NO" } }, "ADMIN")]);
    expect((await aisheSurvey(ctx(typed))).answers.policy).toMatchObject({ nirf: "YES", electives: "NO" });
  });
  it("refuses an answer that is no answer to its question, an unknown one, India, a country twice and a line with nobody", async () => {
    for (const policy of [{ nirf: "PERHAPS" }, { swayamStudents: "many" }, { religion: "YES" }]) expect(await refused(save(typed, { policy }))).toBe("aisheSurvey.refuseAnswer");
    const bad = (foreignStudents: AisheAnswers["foreignStudents"]) => aisheAnswersSaveSchema.safeParse({ year: 2025, foreignStudents }).success;
    expect([bad([{ country: "IN", men: 1, women: 0 }]), bad([{ country: "XX", men: 1, women: 0 }]), bad([{ country: "NP", men: 1, women: 0 }, { country: "NP", men: 1, women: 0 }]), bad([{ country: "NP", men: 0, women: 0 }]), bad([{ country: "NP", men: 1, women: 0 }])]).toEqual([false, false, false, false, true]);
  });
  it("a No beside a list, and a Yes beside none, are said to be open", async () => {
    const no = await save(typed, { policy: { foreignStudents: "NO", nss: "YES" } });
    expect(lacks(no, "FOREIGN_STUDENTS")).toEqual([t("aisheSurvey.missContradiction")]);
    expect(lacks(no, "CORPS")).toContain(t("aisheSurvey.missUnitRoll", { unit: "NSS" }));
    await save(typed, { policy: { foreignStudents: "", nss: "" } });
  });
  it("a college with nothing on record completes the blocks it answers No to", async () => {
    const before = await aisheSurvey(ctx(empty));
    expect(before.blocks.filter((b) => !b.missing.length).map((b) => b.code)).toEqual([]);
    const all = Object.fromEntries(AISHE_QUESTIONS.map((q) => [q.code, q.kind === "NUMBER" ? "0" : "NO"]));
    const after = await save(empty, { policy: all });
    expect(after.blocks.filter((b) => b.missing.length).map((b) => b.code)).toEqual(["ENROLMENT", "RESULTS"]);
  });
  it("No placement cell completes that block where nobody was placed, and is said to be open where somebody was", async () => {
    const c = await college("No cell");
    const [one] = await students(c, await programme(c, "ZZBE", "UG", 4, 20), 2022, 4, ["M GENERAL"], "2026-07-10");
    expect(lacks(await save(c, { policy: { placementCell: "YES" } }), "PLACEMENT")).not.toEqual([]);
    expect(lacks(await save(c, { policy: { placementCell: "NO" } }), "PLACEMENT")).toEqual([]);
    const drive = (await db.drive.create({ data: { schoolId: c.id, companyId: companies[0]!, kind: "ON_CAMPUS", title: "ZZ drive", packageMinRupees: 0, packageMaxRupees: 0, createdByUserId: c.admin.user }, select: { id: true } })).id;
    await db.offer.create({ data: { schoolId: c.id, driveId: drive, studentMembershipId: one!, packageRupees: 500_000, kind: "JOB", byUserId: c.admin.user } });
    expect(lacks(await aisheSurvey(ctx(c)), "PLACEMENT")).toContain(t("aisheSurvey.missContradiction"));
  });
  it("is the desk's and the office's to type and the principal's to read; no teacher's, and no school's", async () => {
    expect((await aisheSurvey(ctx(typed, "PRINCIPAL"))).canEdit).toBe(false);
    expect(await refused(save(typed, { policy: { nirf: "NO" } }, "PRINCIPAL"))).toBe("access.wrongRoleForThisAction");
    expect(await refused(aisheSurvey(ctx(typed, "FACULTY")))).toBe("access.wrongRoleForThisAction");
    expect(await refused(aisheSurvey(ctx(typed), 2027))).toBe("iqac.countedRefuseYear");
    const school = await college("School", "SCHOOL", []);
    expect(await refused(aisheSurvey(ctx(school)))).not.toBe("went through");
    // Not one of the councils' worksheets.
    expect(WORKSHEET_KINDS as readonly string[]).not.toContain("AISHE_ANSWERS");
  });
});

describe("the page, its forms and the doors", () => {
  const wrap = (node: React.ReactNode) => React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node));
  const page = async (c: College, role: "IQAC" | "PRINCIPAL" | "ADMIN" = "IQAC", query: { year?: string } = {}) => {
    who.ctx = ctx(c, role);
    return renderToStaticMarkup(wrap(await SurveyPage({ searchParams: Promise.resolve(query) }))).replaceAll("&#x27;", "'");
  };
  const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries({ year: "2025", ...fields })) f.set(k, v); return f; };

  it("shows each block with what it lacks, the checks, the questions and the lists", async () => {
    const html = await page(full);
    expect(html).toContain("Blocks complete for 2025-26: 1 of 13.");
    expect(html).toContain("first-year students 23, approved intake 20");
    expect(html).toContain('href="#survey-DIGITAL"');
    expect(html).toContain('id="survey-DIGITAL"');
    for (const text of ["Save the answers", "Company 1", "Foreign institution 3", "Bhutan", "What the sheet will say"]) expect(html).toContain(text);
    const hindi = translator("hi", "COLLEGE")("aisheSurvey.block.HOSTELS");
    expect(hindi).toBe("छात्रावास");
  });
  it("the principal reads it with nothing to press, and a year not begun is refused beside its box", async () => {
    const html = await page(typed, "PRINCIPAL");
    expect(html).toContain("ZZ Partner Mills");
    expect(html).not.toContain("Save the answers");
    expect(html).not.toContain("Save the list");
    expect(await page(typed, "IQAC", { year: "2027" })).toContain("That academic year has not begun yet.");
    expect(await page(typed, "IQAC", { year: "20" })).toContain("Type a year from 2000 to 2026.");
  });
  it("the filings page's card leads to it", async () => {
    const html = renderToStaticMarkup(wrap(FilingCards({ t, council: await councilOverview(ctx(typed)) })));
    expect(html).toContain('href="/iqac/documents/survey"');
  });
  it("the questions' form sends only what changed, so a page left open undoes nobody else's answer", async () => {
    who.ctx = ctx(typed);
    await save(typed, { policy: { fourYearUg: "YES" } });
    // Drawn before that save: the box still holds the empty answer it was drawn with.
    expect(await saveSurveyAnswersAction(FORM_IDLE, form({ "policy.fourYearUg": "", "was.policy.fourYearUg": "", "policy.entryExit": "NO", "was.policy.entryExit": "" }))).toMatchObject({ ok: true, message: t("aisheSurvey.saved") });
    expect((await aisheSurvey(ctx(typed))).answers.policy).toMatchObject({ fourYearUg: "YES", entryExit: "NO" });
    expect(await saveSurveyAnswersAction(FORM_IDLE, form({ "policy.startUps": "-2", "was.policy.startUps": "" }))).toMatchObject({ ok: false, field: "policy.startUps", message: t("aisheSurvey.refuseAnswer") });
  });
  it("a list's form leaves empty lines out and names the box that is wrong", async () => {
    who.ctx = ctx(typed);
    const listsVersion = async () => (await aisheSurvey(ctx(typed))).listsVersion;
    const lines = { lines: "4", "name.0": "", "since.0": "", "programme.0": "", "name.2": "ZZ Second Works", "since.2": "2021", "programme.2": "" };
    expect(await saveIndustryPartnersAction(FORM_IDLE, form({ ...lines, "since.2": "1700", listsVersion: await listsVersion() }))).toMatchObject({ ok: false, field: "since.2" });
    expect(await saveIndustryPartnersAction(FORM_IDLE, form({ ...lines, listsVersion: await listsVersion() }))).toMatchObject({ ok: true });
    expect((await aisheSurvey(ctx(typed))).answers.industryPartners).toEqual([{ name: "ZZ Second Works", since: 2021 }]);
    expect(await saveForeignStudentsAction(FORM_IDLE, form({ lines: "3", "country.1": "NP", "men.1": "", "women.1": "", listsVersion: await listsVersion() }))).toMatchObject({ ok: false, field: "men.1", message: t("aisheSurvey.refuseNoStudents") });
  });
  it("a saved list draws its own form afresh and leaves what is typed in the other two", async () => {
    who.ctx = ctx(typed);
    const keys = async () => {
      const found: string[] = [];
      const walk = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(walk);
        if (!React.isValidElement<{ children?: unknown; action?: unknown }>(node)) return;
        if (typeof node.type === "function" && node.type.name === "Lists") return walk((node.type as (p: object) => unknown)(node.props));
        if (node.props.action && node.key) found.push(node.key);
        walk(node.props.children);
      };
      walk(await SurveyPage({ searchParams: Promise.resolve({}) }));
      return found.slice(-3);
    };
    const before = await keys();
    expect(before).toHaveLength(3);
    await save(typed, { listsVersion: (await aisheSurvey(ctx(typed))).listsVersion, industryPartners: [{ name: "ZZ Third Works" }] });
    const after = await keys();
    expect(after.map((k, i) => k === before[i])).toEqual([false, true, true]);
  });
  it("the doors read and save for the desk, and turn a teacher away", async () => {
    const signedIn = async (p: Who, role: "IQAC" | "FACULTY") => {
      __resetCookies();
      __setHeaders({});
      await createSession(p.user, { schoolId: typed.id, role });
    };
    const url = "http://localhost/api/v1/iqac/survey-answers";
    const post = (body: object) => POST(new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    await signedIn(typed.iqac, "IQAC");
    const read = await GET(new Request(`${url}?year=2025`));
    expect(read.status).toBe(200);
    expect(JSON.stringify(await read.json())).toContain('"code":"FOREIGN_COLLABORATIONS"');
    expect((await post({ year: 2025, policy: { nirf: "NO" } })).status).toBe(200);
    expect((await post({})).status).toBe(422);
    expect((await post({ year: 2025, listsVersion: "old", foreignStudents: [] })).status).toBe(409);
    await signedIn(typed.faculty, "FACULTY");
    expect((await GET(new Request(url))).status).toBe(403);
    expect((await post({ year: 2025, policy: { nirf: "YES" } })).status).toBe(403);
    __resetCookies();
    __setHeaders({});
  });
  it("says that the sheet is older than the answers, and closes them once the year's survey is filed", async () => {
    const made = await db.collegeFiling.create({ data: { schoolId: typed.id, kind: "AISHE", year: 2025, format: "CSV", body: "zz", hash: "zz", generatedAt: new Date("2026-12-20T06:00:00Z"), generatedByUserId: typed.iqac.user }, select: { id: true } });
    expect((await aisheSurvey(ctx(typed))).sheet).toMatchObject({ behind: true });
    expect(await page(typed)).toContain("before your latest answers");
    await db.collegeFiling.update({ where: { id: made.id }, data: { status: "FILED" } });
    expect(await refused(save(typed, { policy: { nirf: "YES" } }))).toBe("councilFilings.refuseSignedOff");
    const html = await page(typed);
    expect(html).toContain("marked as filed");
    expect(html).not.toContain("Save the answers");
    // The mark taken back, the answers open again.
    await db.collegeFiling.update({ where: { id: made.id }, data: { status: "DRAFT" } });
    expect((await save(typed, { policy: { nirf: "YES" } })).answers.policy).toMatchObject({ nirf: "YES" });
  });
});

describe("the words of the survey's page and its sheet", () => {
  let c: College;
  let pupils: string[];
  const intern = (s: string, fromKey: string, toKey: string, status: string) => db.internship.create({ data: { schoolId: c.id, studentMembershipId: s, companyName: "ZZ Works", kind: "INDUSTRY", fromKey, toKey, hours: 100, windowSemester: 8, supervisorName: "ZZ", status } });
  const inLanguage = async (locale: "en" | "hi" | "mr", year = 2025) => {
    __setCookie(LOCALE_COOKIE, locale);
    try { return await aisheSurvey(ctx(c), year); } finally { __resetCookies(); }
  };
  beforeAll(async () => {
    c = await college("Words");
    pupils = await students(c, await programme(c, "ZZPGD", "PG_DIPLOMA", 2, 20), 2024, 2, ["M GENERAL", "F GENERAL", "F SC"]);
  }, 60_000);

  it("says that no internship is on record only where none is, and otherwise how many wait to be judged", async () => {
    await save(c, { year: 2024, policy: { internshipCell: "YES" } });
    // One only proposed is on record too, so the sentence speaks of approved ones.
    await intern(pupils[0]!, "2025-02-01", "2025-03-31", "PROPOSED");
    const none = "No approved internship that began in 2024-25 is on record.";
    expect(lacks(await aisheSurvey(ctx(c), 2024), "INTERNS")).toContain(none);
    for (const s of pupils) await intern(s, "2025-01-05", "2025-03-04", "APPROVED");
    const waiting = "Internships of the year whose report is not yet judged, and which are not counted: 3.";
    expect(lacks(await aisheSurvey(ctx(c), 2024), "INTERNS").filter((x) => x === none || x === waiting)).toEqual([waiting]);
  });
  it("prints the level of an intern in words", async () => {
    await intern(pupils[1]!, "2026-01-05", "2026-03-06", "EVALUATED");
    expect(said(await aisheSurvey(ctx(c)), "INTERNS")).toContain("Postgraduate diploma, 2 months | Interns: Male / Female / Transgender / Gender not on record / Total | 0 / 1 / 0 / 0 / 1");
  });
  it("adds the open questions of the two units into one line", async () => {
    expect(lacks(await aisheSurvey(ctx(c)), "CORPS")).toEqual(["Questions not answered: 2."]);
  });
  it("names the unit whose roll is empty, and the one whose No stands beside a roll", async () => {
    const empty = (unit: string) => `${unit}: no student is on its roll for this year. Its officer enrols them on the unit's page.`;
    expect(lacks(await save(c, { policy: { ncc: "YES", nss: "YES" } }), "CORPS")).toEqual([empty("NCC"), empty("NSS")]);
    expect(lacks(await save(c, { policy: { ncc: "", nss: "YES" } }), "CORPS")).toEqual([empty("NSS"), "Questions not answered: 1."]);
    await db.corpsEnrolment.createMany({ data: ["NCC", "NSS"].map((corps, i) => ({ schoolId: c.id, corps, studentMembershipId: pupils[i]!, enrolledOn: "2025-08-01" })) });
    expect(lacks(await save(c, { policy: { ncc: "NO", nss: "NO" } }), "CORPS")).toEqual(["NCC", "NSS"].map((unit) => `${unit}: the answer is No, but students are on its roll for this year. Take the answer back, or ask its officer to correct the roll.`));
  });
  it("says that no bed is recorded for the day or before, with the day in the reader's own words, where none ever was and where the first came later", async () => {
    const house = (await db.hostel.create({ data: { schoolId: c.id, name: "ZZ House", kind: "BOYS", capacity: 50 }, select: { id: true } })).id;
    const words = {
      en: "Who lived in the hostels on 31 December 2025 is not on record here: no bed is recorded for that day or before.",
      hi: "31 दिसंबर 2025 को छात्रावासों में कौन रहता था, यह यहाँ दर्ज नहीं है: उस दिन या उससे पहले का कोई बिस्तर दर्ज नहीं है।",
      mr: "31 डिसेंबर, 2025 रोजी वसतिगृहांत कोण राहत होते हे येथे नोंदलेले नाही: त्या दिवसाची किंवा त्यापूर्वीची एकही खाट नोंदलेली नाही.",
    };
    for (const locale of ["en", "hi", "mr"] as const) expect(lacks(await inLanguage(locale), "HOSTELS")).toEqual([words[locale]]);
    // The sheet is in English, whoever makes it.
    expect((await buildFiling(c.id, "AISHE", 2025, null)).body).toContain(words.en);
    const room = (await db.hostelRoom.create({ data: { schoolId: c.id, hostelId: house, number: "1", beds: 1 }, select: { id: true } })).id;
    await db.hostelAllotment.create({ data: { schoolId: c.id, membershipId: pupils[0]!, roomId: room, bed: 1, fromDate: "2026-02-01", status: "ACTIVE", allottedByUserId: c.admin.user } });
    expect(lacks(await inLanguage("en"), "HOSTELS")).toEqual([words.en]);
  });
  it("calls the placement cell in Marathi what the menu does", () => {
    const mr = translator("mr", "COLLEGE");
    const cell = mr("placement.cellNav");
    expect(mr("aisheSurvey.q.placementCell")).toContain(cell);
    expect(mr("aisheSurvey.missPublished", { year: 2026 })).toContain(cell);
    for (const key of ["q.placementCell", "missPublished", "missPlacement", "block.PLACEMENT"] as const) expect(mr(`aisheSurvey.${key}`)).not.toContain("नोकरी");
  });
  it("says that the sheet names more that is not counted than the page does", () => {
    const more = { en: "The sheet names a few more, such as counts by level and the foreign students by programme.", hi: "पत्रक में कुछ और बातें भी लिखी हैं, जैसे स्तर के अनुसार संख्याएँ और कार्यक्रम के अनुसार विदेशी विद्यार्थी।", mr: "पत्रकात आणखी काही बाबी दिल्या आहेत, जसे स्तरनिहाय संख्या आणि अभ्यासक्रमनिहाय परदेशी विद्यार्थी." };
    for (const locale of ["en", "hi", "mr"] as const) expect(translator(locale, "COLLEGE")("aisheSurvey.notHeld")).toContain(more[locale]);
  });
  it("writes how long an internship was without the years it did not last, and one of a thing as one", async () => {
    const spans = [["2026-01-05", "2026-03-06", "2 months"], ["2026-01-05", "2026-02-06", "1 month"], ["2025-07-01", "2026-06-30", "1 year"], ["2025-07-01", "2026-07-31", "1 year 1 month"], ["2025-07-01", "2027-08-31", "2 years 2 months"], ["2026-01-05", "2026-01-15", "less than half a month"]] as const;
    for (const [from, to, words] of spans) {
      await db.internship.deleteMany({ where: { schoolId: c.id, status: "EVALUATED" } });
      await intern(pupils[1]!, from, to, "EVALUATED");
      const line = said(await aisheSurvey(ctx(c)), "INTERNS").find((l) => l.startsWith("Postgraduate diploma, "))!;
      expect(line.slice(0, line.indexOf(" | "))).toBe(`Postgraduate diploma, ${words}`);
    }
  });
  it("says that an intern's level is not on record where the seat here is of a later course", async () => {
    const [later] = await students(c, await programme(c, "ZZNEW", "PG", 2, 20), 2026, 1, ["F GENERAL"]);
    await intern(later!, "2026-01-05", "2026-03-06", "EVALUATED");
    const lines = said(await aisheSurvey(ctx(c)), "INTERNS");
    expect(lines.some((l) => l.startsWith("Level not on record, 2 months | Interns: "))).toBe(true);
    expect(lines.filter((l) => l.startsWith(", ") || l.startsWith("PG, "))).toEqual([]);
  });
  it("tells whoever finds a list changed to copy what they typed and open the page again, and speaks of the next sheet and not of one already made", () => {
    const open = { en: "open the page again", hi: "पृष्ठ फिर खोलें", mr: "पान पुन्हा उघडा" };
    const next = { en: "Saved. The next sheet you make will have it.", hi: "सहेजा गया। अगला पत्रक जो आप बनाएँगे, उसमें यह होगा।", mr: "जतन केले. तुम्ही पुढचे पत्रक बनवाल त्यात हे असेल." };
    for (const locale of ["en", "hi", "mr"] as const) {
      const words = translator(locale, "COLLEGE");
      expect(words("aisheSurvey.refuseChanged")).toContain(open[locale]);
      expect(words("aisheSurvey.saved")).toBe(next[locale]);
    }
  });
  it("says of a single box what to type or choose in it", async () => {
    who.ctx = ctx(c);
    const { listsVersion } = await aisheSurvey(ctx(c));
    const post = async (action: typeof saveIndustryPartnersAction, fields: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ year: "2025", listsVersion, lines: "2", ...fields })) f.set(k, v);
      const s = await action(FORM_IDLE, f);
      return [s.field, s.message];
    };
    expect(await post(saveIndustryPartnersAction, { "name.1": "", "since.1": "2019" })).toEqual(["name.1", "Write the company's name."]);
    for (const since of ["19", "2019.5", "abc"]) expect(await post(saveIndustryPartnersAction, { "name.0": "ZZ Mills", "since.0": since })).toEqual(["since.0", "Type the year in four figures, such as 2019."]);
    // The sheet of 2025–26 runs into 2026 and no further.
    expect(await post(saveIndustryPartnersAction, { "name.1": "ZZ Mills", "since.1": "2027" })).toEqual(["since.1", "This year is later than the year of this sheet."]);
    expect(aisheAnswersSaveSchema.safeParse({ year: 2025, industryPartners: [{ name: "ZZ Mills", since: 2026 }] }).success).toBe(true);
    expect(await post(saveForeignCollaborationsAction, { "name.0": "ZZ University", "country.0": "" })).toEqual(["country.0", "Choose the country."]);
    expect(await post(saveForeignCollaborationsAction, { "name.0": "", "country.0": "DE" })).toEqual(["name.0", "Write the institution's name."]);
    expect(await post(saveForeignCollaborationsAction, { "name.0": "ZZ University", "country.0": "DE", "students.0": "two" })).toEqual(["students.0", "Type a whole number, 0 or more."]);
    expect(await post(saveForeignStudentsAction, { "country.0": "", "men.0": "3" })).toEqual(["country.0", "Choose the country."]);
    expect(await post(saveForeignStudentsAction, { "country.0": "NP", "men.0": "3", "women.0": "-1" })).toEqual(["women.0", "Type a whole number, 0 or more."]);
  });
  it("puts the link to a block's questions under the sentence, and tells the principal who answers", async () => {
    const draw = async (role: "IQAC" | "PRINCIPAL") => {
      who.ctx = ctx(c, role);
      return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await SurveyPage({ searchParams: Promise.resolve({}) }))));
    };
    const desk = await draw("IQAC");
    expect(desk).toMatch(/<\/p><a [^>]*href="#survey-DIGITAL"/);
    expect(desk).not.toMatch(/<p>[^<]*<a [^>]*href="#survey-/);
    expect(desk).not.toContain(t("aisheSurvey.readOnly"));
    expect(await draw("PRINCIPAL")).toContain(t("aisheSurvey.readOnly"));
  });
});
