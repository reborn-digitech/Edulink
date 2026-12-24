/**
 * The figures of the wave's first part read against each other (24 December 2026): one paper, page or sheet beside
 * another of the same college and year.
 *
 *   Seats      A year before a programme's first has none, for every reader, unless a letter gives that year some.
 *   Ranking    The seats, the students enrolled and their categories are of the same levels, and the sheet says which are left out.
 *   NAAC       The table by category adds up to the number of students; the first letter counts its own year's programmes.
 *   AICTE      A PGDM is asked what an MBA is; the disclosure stays for the years its course ran in, and the public page
 *              lists what is open on the day.
 *
 * Scratch ZZ colleges of this suite's own, removed afterwards by the ids collected here. The clock stands at 24 December 2026.
 */
import { randomUUID } from "node:crypto";
import React from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { FILING_TEXT as L, programmeSaveSchema } from "@edulink/contracts";
import { academicsStructure, aicteTeachers, normProgrammes, saveProgramme } from "@/lib/academics";
import { aicteSheet } from "@/lib/aicte-sheet";
import { approvedSeats } from "@/lib/approval-seats";
import { approvals } from "@/lib/approvals";
import { admitStudent } from "@/lib/college-admissions";
import { filingsOf } from "@/lib/council-filings";
import { saveEnteredInputs } from "@/lib/iqac";
import { gatherFacts, rankingBasis, rankingOf } from "@/lib/iqac-facts";
import { seatYears } from "@/lib/iqac-facts/seats";
import { nbaCollegeFacts, nbaReportFacts } from "@/lib/nba-facts";
import { buildFiling, disclosureApplies, disclosureDocument, disclosureState, generateFilingAs, setDisclosure, type FilingDocument } from "@/lib/iqac-filings";
import { translator } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import { collegesWithAicteProgramme } from "@/lib/streams";
import ProgrammesPage from "@/app/(app)/admin/academics/programmes/page";
import { renderToStaticMarkup } from "react-dom/server";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", async (actual) => ({ ...(await actual<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (actual) => ({ ...(await actual<typeof import("next/navigation")>()), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push() {}, replace() {}, refresh() {} }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));
vi.mock("@/lib/i18n", async (actual) => ({ ...(await actual<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/lib/tenancy", async (actual) => ({ ...(await actual<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.stubGlobal("React", React);

const db = new PrismaClient();
const STAMP = Date.now();
const NOW = new Date("2026-12-24T06:00:00.000Z");
const schools: string[] = [];
const users: string[] = [];
const id = () => `zzgmf${randomUUID().replaceAll("-", "")}`;
let n = 0;

type Made = { id: string; dept: string; scheme: string; code: string };
type College = { id: string; p: Record<string, Made> };
async function college(name: string, streams: string[]): Promise<College> {
  n += 1;
  const s = await db.school.create({ data: { name: `ZZ Gap mendfig ${name} ${STAMP}`, slug: `zz-gap-mendfig-${n}-${STAMP}`, code: `ZGMF${n}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-mendfig-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", nirfCategory: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(streams) }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "ADMISSIONS", "IQAC", "FEES"].map((module) => ({ schoolId: s.id, module })) });
  return { id: s.id, p: {} };
}
/** A programme with a department of its own code, a scheme and `courses` courses. */
async function programme(c: College, code: string, level: string, durationYears: number, intake: number, more: object = {}, courses = 0): Promise<Made> {
  const dept = (await db.department.create({ data: { schoolId: c.id, code: `D${code}`, name: `ZZ Department ${code}` }, select: { id: true } })).id;
  const p = (await db.programme.create({ data: { schoolId: c.id, departmentId: dept, code, name: `ZZ ${code}`, level, durationYears, intake, regulator: "UGC", ...more }, select: { id: true } })).id;
  const scheme = (await db.scheme.create({ data: { schoolId: c.id, programmeId: p, name: `ZZ scheme ${code}`, effectiveYear: 2018 }, select: { id: true } })).id;
  if (courses) await db.course.createMany({ data: Array.from({ length: courses }, (_, i) => ({ schoolId: c.id, schemeId: scheme, code: `${code}${i + 1}`, name: `ZZ ${code} course ${i + 1}`, semester: 1 })) });
  return (c.p[code] = { id: p, dept, scheme, code });
}
type Told = { entry?: number; yearOfStudy?: number; gender?: string; category?: string; left?: string; status?: string };
/** One student, on a programme's rolls or, with none, on the college's alone. */
async function student(c: College, p: Made | null, o: Told = {}): Promise<string> {
  const [user, membership] = [id(), id()];
  const entry = o.entry ?? 2025;
  await db.user.create({ data: { id: user, name: "ZZ Gap mendfig student", email: `${user}@test.invalid`, prefs: "{}" } });
  users.push(user);
  await db.membership.create({ data: { id: membership, userId: user, schoolId: c.id, role: "STUDENT", status: "ACTIVE", joinedAt: new Date(`${entry}-07-01T06:00:00Z`), leftAt: o.left ? new Date(`${o.left}T12:00:00Z`) : null } });
  await db.pupilRecord.create({ data: { schoolId: c.id, studentMembershipId: membership, gender: o.gender ?? "F", category: o.category ?? null, yearOfEntry: entry } });
  if (p) {
    await db.studentProgramme.create({ data: { schoolId: c.id, studentMembershipId: membership, programmeId: p.id, schemeId: p.scheme, entryYear: entry, yearOfStudy: o.yearOfStudy ?? 1 } });
    await db.programmeEnrolment.create({ data: { schoolId: c.id, studentMembershipId: membership, programmeId: p.id, yearOfEntry: entry, category: "OPEN", quota: "CAP", status: o.status ?? "ACTIVE" } });
  }
  return membership;
}
async function person(c: College, role: "ADMIN" | "IQAC" | "FACULTY"): Promise<ActiveContext> {
  const user = id();
  await db.user.create({ data: { id: user, name: `ZZ Gap mendfig ${role}`, email: `${user}@test.invalid`, prefs: "{}" } });
  users.push(user);
  const membershipId = (await db.membership.create({ data: { userId: user, schoolId: c.id, role, status: "ACTIVE" }, select: { id: true } })).id;
  return { sessionId: "zz", membershipId, schoolId: c.id, role, user: { id: user, name: "ZZ Gap mendfig", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false } } as unknown as ActiveContext;
}
const desk = (ctx: ActiveContext) => ({ schoolId: ctx.schoolId!, userId: ctx.user.id, membershipId: ctx.membershipId!, role: ctx.role }) as Parameters<typeof generateFilingAs>[0];
const cells = (csv: string) => csv.trim().split("\r\n").map((l) => l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => x.replace(/^"|"$/g, "")));
const section = (d: FilingDocument, heading: string) => d.sections.find((s) => s.heading.startsWith(heading))!;
const listed = (d: FilingDocument) => section(d, L.programmes).table!.rows.map((r) => r[0]);

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterAll(async () => {
  vi.useRealTimers();
  if (schools.length) {
    const members = await db.membership.findMany({ where: { schoolId: { in: schools } }, select: { userId: true } });
    await db.notification.deleteMany({ where: { schoolId: { in: schools } } });
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
    users.push(...members.map((m) => m.userId));
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: [...new Set(users)] } } });
  await db.$disconnect();
}, 240_000);

describe("a college whose courses begin, close and are of several levels", () => {
  let c: College;
  let office: ActiveContext;
  let quality: ActiveContext;
  beforeAll(async () => {
    c = await college("numbers", ["COMMERCE"]);
    [office, quality] = [await person(c, "ADMIN"), await person(c, "IQAC")];
    await programme(c, "BCO", "UG", 3, 60, {}, 3);
    await programme(c, "NEW", "UG", 3, 30, { startYear: 2025 });
    // Its last student passed in the results of June 2026, and it was closed in August.
    await programme(c, "RES", "UG", 3, 20, { archivedAt: new Date("2026-08-05T06:00:00Z") });
    await programme(c, "PHD", "DOCTORATE", 3, 5);
    await programme(c, "CERT", "CERTIFICATE", 1, 25, { months: 6 });
    await programme(c, "OLD", "UG", 3, 40, { archivedAt: new Date("2025-02-01T06:00:00Z") }, 2);
    await student(c, c.p.BCO!, { category: "OBC", gender: "M" });
    await student(c, c.p.BCO!, { category: "SC" });
    await student(c, c.p.NEW!, { category: "OBC", gender: "M" });
    await student(c, c.p.RES!, { entry: 2023, yearOfStudy: 3, category: "SC", left: "2026-07-10", status: "COMPLETED" });
    await student(c, c.p.PHD!, { category: "OBC" });
    await student(c, c.p.PHD!, { category: "SC" });
    await student(c, c.p.CERT!, { category: "OBC" });
    // On the rolls and in no programme yet: among the students, with a category like anybody.
    await student(c, null, { category: "SC" });
  }, 240_000);

  it("a year before a programme's first has no seats for any reader; a letter that names the year gives it some", async () => {
    const seats = async () => { const of = await approvedSeats(c.id); return [2023, 2024, 2025].map((y) => of({ id: c.p.NEW!.id, intake: 30 }, y).seats); };
    expect(await seats()).toEqual([0, 0, 30]);
    expect((await approvals(office, { session: 2024 })).courses.map((x) => x.code)).toEqual(["BCO", "CERT", "PHD", "RES"]);
    // The register's seats of a session are NAAC's of the year.
    for (const session of [2023, 2024, 2025, 2026]) {
      const register = (await approvals(office, { session })).courses.reduce((a, x) => a + x.seats, 0);
      const [naac] = await seatYears(c.id, [session], "Asia/Kolkata");
      expect([session, register]).toEqual([session, naac!.approved]);
    }
    const letter = await db.collegeApproval.create({ data: { schoolId: c.id, kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", state: "GRANTED", letterNumber: "ZZ/U/24", letterDate: "2024-05-02", fromSession: 2024, toSession: 2024, createdByUserId: office.user.id, seats: { create: [{ schoolId: c.id, programmeId: c.p.NEW!.id, seats: 10 }] } }, select: { id: true } });
    expect(await seats()).toEqual([0, 10, 30]);
    expect((await approvals(office, { session: 2024 })).courses.find((x) => x.code === "NEW")).toMatchObject({ seats: 10, seatsFrom: "letter" });
    expect((await seatYears(c.id, [2024], "Asia/Kolkata"))[0]!.approved).toBe(120);
    await db.collegeApproval.delete({ where: { id: letter.id } });
  });

  it("the ranking sheet's seats, students and categories are of the same levels, without the years before a course began, and it says which levels are left out", async () => {
    const sheet = async () => {
      const rows = cells((await buildFiling(c.id, "NIRF", 2025, null)).body).filter((r) => r[0] === "TLR" && r[1] === "SS");
      const value = (of: string) => rows.find((r) => r[2] === of)?.[3];
      return { intake: value(L.intake), enrolled: value(L.enrolled), categories: rows.filter((r) => ![L.intake, L.enrolled, L.levelsNotCounted].some((x) => x === r[2])).reduce((a, r) => a + Number(r[3]), 0), said: value(L.levelsNotCounted) };
    };
    // BCO 180, NEW 30, RES 60, CERT 25; the PHD's 15 seats and 2 scholars in none of the lines.
    expect(await sheet()).toEqual({ intake: "295", enrolled: "6", categories: 6, said: "Doctorate 2" });
    const share = async () => (await rankingOf(c.id, 2025)).inputs.womenStudentsPct;
    // 4 women of the 6 students enrolled, not 6 of 8.
    expect(await share()).toBeCloseTo((4 / 6) * 100, 6);
    expect(rankingBasis(translator("en"), await rankingOf(c.id, 2025)).lines).toContain("Levels whose seats and students are not counted: Doctorate.");
    await db.school.update({ where: { id: c.id }, data: { kind: "AUTONOMOUS_COLLEGE" } });
    expect(await sheet()).toEqual({ intake: "270", enrolled: "5", categories: 5, said: "Doctorate 2; Certificate 1" });
    await db.school.update({ where: { id: c.id }, data: { kind: "COLLEGE" } });
  });

  it("NAAC's table by category adds up to the students counted, one in no programme too, and names the scholars left out", async () => {
    const paper = async (kind: "AQAR" | "SSR") => {
      const table = section(JSON.parse((await buildFiling(c.id, kind, 2025, null)).body) as FilingDocument, L.studentsByCategory);
      return { sum: table.table!.rows.reduce((a, r) => a + Number(r.at(-1)), 0), said: table.paragraphs };
    };
    const students = async () => (await gatherFacts(c.id, "2025-06-01", "2026-05-31", {})).facts.studentsLatest;
    expect([await students(), await paper("AQAR"), await paper("SSR")]).toEqual([6, { sum: 6, said: [`${L.studentsNotInTable}: Doctorate 2`] }, { sum: 6, said: [`${L.studentsNotInTable}: Doctorate 2`] }]);
    await db.school.update({ where: { id: c.id }, data: { kind: "AUTONOMOUS_COLLEGE" } });
    expect([await students(), await paper("AQAR")]).toEqual([5, { sum: 5, said: [`${L.studentsNotInTable}: Doctorate 2; Certificate 1`] }]);
    await db.school.update({ where: { id: c.id }, data: { kind: "COLLEGE" } });
  });

  it("the letter to NAAC counts the programmes of its own year, as the returns of that year do", async () => {
    const counts = async (year: number) => Promise.all((["IIQA", "AISHE", "AFFILIATION_RETURN"] as const).map(async (kind) => (await buildFiling(c.id, kind, year, null)).figures.programmes));
    expect(await counts(2025)).toEqual([5, 5, 5]);
    // RES closed in August 2026, its last student gone with the results: in none of 2026-27.
    expect(await counts(2026)).toEqual([4, 4, 4]);
    expect((await gatherFacts(c.id, "2026-06-01", "2027-05-31", {})).facts.programmes).toBe(4);
  });

  it("the survey says a course's length in months where the office gave them", async () => {
    const lines = cells((await buildFiling(c.id, "AISHE", 2025, null)).body).filter((r) => r[0] === L.programmes).map((r) => r[1]);
    expect(lines).toContain("CERT ZZ CERT (Certificate, 6 months)");
    expect(lines).toContain("BCO ZZ BCO (UG, 3)");
  });

  it("a typed number of courses is held to the courses the form counts beside it", async () => {
    const fileId = `zz-gap-mendfig-${STAMP}`;
    await db.iqacFile.create({ data: { schoolId: c.id, fileId, title: "ZZ courses", purpose: "EVIDENCE", uploadedByUserId: quality.user.id, uploadedByMembershipId: quality.membershipId! } });
    const cycle = (await db.accreditationCycle.create({ data: { schoolId: c.id, framework: "AFFILIATED_UG", institutionType: "COLLEGE", windowFrom: "2025-06-01", windowTo: "2030-05-31", createdByUserId: quality.user.id }, select: { id: true } })).id;
    const save = (value: number) => saveEnteredInputs(quality, cycle, { values: [{ key: "NEW_COURSES", value }], fileIds: [fileId] });
    // Five on record, two of them of the course closed in February 2025.
    await expect(save(4)).rejects.toMatchObject({ key: "iqac.refuseCoursesOver", vars: { total: 3 } });
    await expect(save(3)).resolves.toBeTruthy();
  });
});

describe("a technical college", () => {
  let c: College;
  let office: ActiveContext;
  const AICTE = (stream: string, more: object = {}) => ({ regulator: "AICTE", stream, ...more });
  beforeAll(async () => {
    c = await college("technical", ["ENGINEERING", "MANAGEMENT"]);
    office = await person(c, "ADMIN");
    await programme(c, "BENEW", "UG", 4, 60, AICTE("ENGINEERING", { startYear: 2026 }));
    await programme(c, "BENEXT", "UG", 4, 60, AICTE("ENGINEERING", { startYear: 2027 }));
    await programme(c, "MBA", "PG", 2, 60, AICTE("MANAGEMENT"));
    await programme(c, "PGDM", "PG_DIPLOMA", 2, 60, AICTE("MANAGEMENT", { months: 18 }));
    await programme(c, "PGDE", "PG_DIPLOMA", 1, 30, AICTE("ENGINEERING"));
    // The platform keeps computer applications in the management stream: this one is no PGDM.
    await programme(c, "PGDCA", "PG_DIPLOMA", 1, 20, AICTE("MANAGEMENT", { name: "ZZ Post Graduate Diploma in Computer Applications" }));
    // Closed this month; its last student left in September.
    await programme(c, "BBA", "UG", 3, 45, AICTE("MANAGEMENT", { archivedAt: new Date("2026-12-10T06:00:00Z") }));
    await student(c, c.p.MBA!, { entry: 2026 });
    await student(c, c.p.PGDM!, { entry: 2026 });
    await student(c, c.p.PGDE!, { entry: 2026 });
    await student(c, c.p.BBA!, { entry: 2025, left: "2026-09-10", status: "LEFT" });
    await db.departmentFaculty.create({ data: { schoolId: c.id, departmentId: c.p.BBA!.dept, membershipId: (await person(c, "FACULTY")).membershipId! } });
  }, 240_000);

  it("a course begun this year is asked teachers for one year's seats, one that begins next year for none, and neither was there in 2024-25", async () => {
    const needs = await aicteTeachers(c.id, await normProgrammes(c.id));
    expect(needs.get(c.p.BENEW!.id)).toMatchObject({ seats: 60, teachers: 3, seatsByYear: [{ year: 2026, seats: 60 }] });
    expect(needs.has(c.p.BENEXT!.id)).toBe(false);
    const codes = async (session: number) => (await approvals(office, { session })).courses.map((x) => x.code).filter((x) => x.startsWith("BE"));
    expect([await codes(2024), await codes(2026), await codes(2027)]).toEqual([[], ["BENEW"], ["BENEW", "BENEXT"]]);
    const sheet = await aicteSheet(office, {});
    expect(sheet.departments.filter((d) => d.code.startsWith("DBE")).map((d) => [d.code, d.needed])).toEqual([["DBENEW", 3]]);
    // 60 of the first, 120 of the MBA, 120 of the PGDM, 30 of the PGDE, 20 of the PGDCA and 135 of the BBA.
    expect((await rankingOf(c.id, 2026)).inputs.intake).toBe(485);
    // The office still reads the seats the next one begins with, and is not told that it has no limit now.
    expect((await academicsStructure(office)).programmes.find((p) => p.code === "BENEXT")!.intake).toBe(60);
    who.ctx = office;
    const page = renderToStaticMarkup(await ProgrammesPage({ searchParams: Promise.resolve({}) }));
    expect(page).not.toContain(translator("en")("academics.seatsNowNone", { year: "2026-27" }).slice(0, 40));
  });

  it("whoever is admitted for a year before the first is still held to the number typed", async () => {
    const round = (await db.admissionRound.create({ data: { schoolId: c.id, programmeId: c.p.BENEXT!.id, intakeYear: 2026, kind: "MERIT", name: "ZZ Early", opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date("2030-05-31T00:00:00Z") }, select: { id: true } })).id;
    await db.programme.update({ where: { id: c.p.BENEXT!.id }, data: { intake: 1 } });
    const row = (number: number, status: string) => ({ schoolId: c.id, roundId: round, programmeId: c.p.BENEXT!.id, number, applicantName: `ZZ ${number} Early`, category: "OPEN", socialCategory: "GENERAL", seatKind: "OPEN", quota: "INSTITUTE", status, birthdate: new Date("2006-05-20T00:00:00Z"), antiRaggingStudentAt: NOW, antiRaggingParentAt: NOW, documentsJson: JSON.stringify({ marksheets: { required: true, fileId: "zz", status: "VERIFIED", note: null } }) });
    await db.collegeApplication.create({ data: row(1, "ADMITTED") });
    const second = (await db.collegeApplication.create({ data: row(2, "FEE_DUE"), select: { id: true } })).id;
    await expect(admitStudent(office, second)).rejects.toMatchObject({ key: "collegeOffice.refuseIntakeFull", vars: { intake: 1 } });
    await db.programme.update({ where: { id: c.p.BENEXT!.id }, data: { intake: 60 } });
    await db.admissionRound.delete({ where: { id: round } });
  });

  it("a PGDM is asked the teachers and the computers of an MBA; a postgraduate diploma of engineering or of computer applications has no row", async () => {
    const needs = await aicteTeachers(c.id, await normProgrammes(c.id));
    expect([c.p.MBA!, c.p.PGDM!].map((p) => needs.get(p.id))).toMatchObject([6, 6].map((teachers) => ({ teachers, seats: 120, byRank: { professor: 1, associate: 2, assistant: 4 } })));
    const sheet = await aicteSheet(office, {});
    expect(sheet.notCompared.map((x) => x.code).sort()).toEqual(["PGDCA", "PGDE"]);
    expect(needs.has(c.p.PGDCA!.id)).toBe(false);
    expect(sheet.computers.courses.filter((x) => x.students > 0)).toEqual(["MBA", "PGDM"].map((code) => ({ code, students: 1, studentsPerComputer: 6 })));
  });

  it("the page anyone can read lists what is open on the day, with its length in months; the filing of the year keeps the course closed in it", async () => {
    const today = (await disclosureDocument(c.id, 2026)).document;
    const year = (await disclosureDocument(c.id, 2026, new Date(), "YEAR")).document;
    expect(listed(today)).toEqual(["BENEW", "MBA", "PGDCA", "PGDE", "PGDM"]);
    expect(listed(year)).toEqual(["BBA", "BENEW", "MBA", "PGDCA", "PGDE", "PGDM"]);
    expect(section(today, L.programmes).table!.rows.map((r) => [r[0], r[3]])).toEqual([["BENEW", 4], ["MBA", 2], ["PGDCA", 1], ["PGDE", 1], ["PGDM", "18 months"]]);
    // A college of technical programmes alone names every teacher, also of the department whose course is closed: only the figures are of the programmes listed.
    expect(section(today, L.faculty).table!.rows.map((r) => r[0])).toEqual(["ZZ Gap mendfig FACULTY"]);
    expect(section(today, L.whoIsCounted).rows![0]).toEqual([L.disclosureFigures, L.disclosureFiguresText]);
  });

  it("the engineering report asks nothing of the years before the first year on the course", async () => {
    const setUp = { alliedDepartmentIds: [], engineeringProgrammeIds: [c.p.BENEW!.id], seatKindsAboveApproved: [], firstSessions: [], sharedTeachers: [], notCounted: [] } as unknown as Parameters<typeof nbaReportFacts>[2]["setUp"];
    const f = (await nbaReportFacts(c.id, c.p.BENEW!.id, { year: 2026, format: "TIER2_2025", setUp, figures: [] }))!;
    expect(f.seats.filter((s) => s.year < 2026).every((s) => s.notBegun && s.known && s.seats === 0)).toBe(true);
    expect(f.typable.filter((x) => (x.figure === "FIRST_YEAR_ENTRANTS" || x.figure === "GRADUATED_IN_TIME") && x.year < 2026)).toEqual([]);
    const college = await nbaCollegeFacts(c.id, { year: 2026, format: "TIER2_2025", engineeringProgrammeIds: [c.p.BENEW!.id], firstSessions: [], figures: [] });
    expect(college.seats.map((s) => [s.year, s.notBegun])).toEqual(college.seats.map((s) => [s.year, s.year < 2026]));
  });
});

describe("a technical college changes a programme", () => {
  it("the first year cannot be typed later than its first students came", async () => {
    const c = await college("firstyear", ["ENGINEERING"]);
    const office = await person(c, "ADMIN");
    await programme(c, "BE", "UG", 4, 60, { regulator: "AICTE", stream: "ENGINEERING" });
    await student(c, c.p.BE!, { entry: 2024, yearOfStudy: 3 });
    const p = await db.programme.findUniqueOrThrow({ where: { id: c.p.BE!.id } });
    const save = (startYear: number | null) => saveProgramme(office, programmeSaveSchema.parse({ id: p.id, departmentId: p.departmentId, code: p.code, name: p.name, level: p.level, durationYears: p.durationYears, intake: p.intake, regulator: p.regulator, attendanceThreshold: p.attendanceThreshold, exitPoints: [], startYear }));
    // Every return counts no seats before the first year: the seats of 2024 would be gone while its admissions stand.
    await expect(save(2025)).rejects.toMatchObject({ key: "academics.refuseStartYearAfterStudents", vars: { year: "2024" }, field: "startYear" });
    await expect(save(2024)).resolves.toBeTruthy();
    await expect(save(null)).resolves.toBeTruthy();
    // One without students may begin next year.
    await programme(c, "NEXT", "UG", 4, 60, { regulator: "AICTE", stream: "ENGINEERING" });
    const n = await db.programme.findUniqueOrThrow({ where: { id: c.p.NEXT!.id } });
    await expect(saveProgramme(office, programmeSaveSchema.parse({ id: n.id, departmentId: n.departmentId, code: n.code, name: n.name, level: n.level, durationYears: n.durationYears, intake: n.intake, regulator: n.regulator, attendanceThreshold: n.attendanceThreshold, exitPoints: [], startYear: 2027 }))).resolves.toBeTruthy();
  });

  it("the page anyone can read is said to be behind once a programme on it is closed", async () => {
    const c = await college("behind", ["ENGINEERING"]);
    const quality = await person(c, "IQAC");
    await programme(c, "BE", "UG", 4, 60, { regulator: "AICTE", stream: "ENGINEERING" });
    await programme(c, "ME", "PG", 2, 18, { regulator: "AICTE", stream: "ENGINEERING" });
    const behind = async () => (await disclosureState(quality)).goesOut.behind;
    await setDisclosure(quality, true);
    expect(await behind()).toBe(false);
    await db.programme.update({ where: { id: c.p.ME!.id }, data: { archivedAt: new Date() } });
    expect(await behind()).toBe(true);
    await setDisclosure(quality, true);
    expect(await behind()).toBe(false);
  });
});

describe("a commerce college that closes its one course under AICTE", () => {
  it("keeps the disclosure of the years the course ran in, and is asked for no other and no extension", async () => {
    const c = await college("commerce", ["COMMERCE"]);
    const quality = await person(c, "IQAC");
    await programme(c, "BCOM", "UG", 3, 60);
    await programme(c, "BBA", "UG", 3, 40, { regulator: "AICTE", stream: "MANAGEMENT" });
    await student(c, c.p.BBA!, { entry: 2023, yearOfStudy: 3, left: "2026-07-10", status: "COMPLETED" });
    const gate = async () => [(await filingsOf(c.id)).includes("AICTE_DISCLOSURE"), await disclosureApplies(c.id)];
    expect(await gate()).toEqual([true, true]);
    await db.programme.update({ where: { id: c.p.BBA!.id }, data: { archivedAt: new Date("2026-08-05T06:00:00Z") } });
    expect(await gate()).toEqual([true, true]);
    const asked = (year: number) => generateFilingAs(desk(quality), { kind: "AICTE_DISCLOSURE", year, cycleId: null });
    const paper = await db.collegeFiling.findUniqueOrThrow({ where: { id: await asked(2025) }, select: { body: true } });
    expect(listed(JSON.parse(paper.body) as FilingDocument)).toEqual(["BBA"]);
    // It ran in no part of 2026-27.
    await expect(asked(2026)).rejects.toMatchObject({ key: "councilFilings.refuseNotThatYear", vars: { year: "2026-27" } });
    const page = section((await disclosureDocument(c.id, 2026)).document, L.programmes);
    expect([page.table, page.paragraphs]).toEqual([undefined, [L.noneOpen]]);
    // The council is asked to extend nothing.
    expect((await collegesWithAicteProgramme([c.id])).has(c.id)).toBe(false);
    // A college that never had one is not offered it.
    await db.programme.update({ where: { id: c.p.BBA!.id }, data: { regulator: "UGC" } });
    expect(await gate()).toEqual([false, false]);
    await expect(asked(2025)).rejects.toMatchObject({ key: "councilFilings.refuseNotApplicable" });
  });
});
