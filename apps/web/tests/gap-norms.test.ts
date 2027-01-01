/**
 * AICTE's working sheet for a session (the piece "norms", 24 December 2026): papers, seats and admissions, teachers by rank
 * and by department, computers, what is short, and the button that makes a shortfall a point.
 *
 *   the plan's cases   360 seats at 20 need 18 teachers, 2, 4 and 12 by rank, and 1, 3 and 11 are short 1, 1 and 1; of three
 *                      visiting teachers two count; 17 of 60 admitted is under the 30 % line and 18 is not; 360 students
 *                      need 36 computers;
 *   one figure         the teachers a department needs are the load page's, for a mixed department too;
 *   the button         under the letter, return or visit chosen; pressed twice, at once or on another day, one point.
 *
 * Three scratch ZZ colleges and a ZZ school of this suite's own, removed by the ids collected here. The clock stands at
 * 23 December 2026.
 */
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToPipeableStream } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { aicteAdjunctsCounted, aicteComputersNeeded, aicteFewAdmissions, aictePointsSchema, aicteSheetSchema, aicteTeachersNeeded, type AictePoints } from "@edulink/contracts";
import * as academics from "@/lib/academics";
import { aictePoints, aicteSheet, aicteSheetFile } from "@/lib/aicte-sheet";
import { ENDPOINTS } from "@/lib/api-catalog";
import { translator } from "@/lib/i18n/dictionary";
import { FORM_IDLE } from "@/lib/form-state";
import type { ActiveContext } from "@/lib/session";
import { ToastProvider } from "@/components/ui/toast";

const who = vi.hoisted(() => ({ ctx: null as unknown, locale: "en" as "en" | "hi" | "mr" }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), usePathname: () => "/admin/approvals/aicte", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }) }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => translator(who.locale), useLocale: () => who.locale }));
vi.mock("@/lib/i18n/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n/server")>()), getT: async () => translator(who.locale), getLocale: async () => who.locale }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), getSession: async () => who.ctx }));

vi.stubGlobal("React", React);
const db = new PrismaClient();
const STAMP = Date.now();
const users: string[] = [];
const schools: Record<string, string> = {};
const people: Record<string, ActiveContext> = {};
const names: Record<string, string> = {};
const id = () => `c${randomUUID().replaceAll("-", "").slice(0, 24)}`;

async function person(school: string, key: string, role: string, joined = "2020-06-15", left?: string): Promise<string> {
  const user = id();
  names[key] = `ZZ Norms ${key}`;
  await db.user.create({ data: { id: user, name: names[key]!, email: `${user}@test.invalid`, prefs: "{}", isMinor: false, birthdate: new Date("1985-01-01T00:00:00Z") } });
  users.push(user);
  const m = (await db.membership.create({ data: { userId: user, schoolId: schools[school]!, role, status: left ? "INACTIVE" : "ACTIVE", joinedAt: new Date(`${joined}T00:00:00Z`), ...(left ? { leftAt: new Date(`${left}T06:00:00Z`) } : {}) }, select: { id: true } })).id;
  people[key] = { sessionId: "zz", membershipId: m, schoolId: schools[school]!, role, user: { id: user, name: names[key], preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperAdmin: false } } as unknown as ActiveContext;
  return m;
}
const dept: Record<string, string> = {};
async function department(school: string, code: string) {
  dept[code] = (await db.department.create({ data: { schoolId: schools[school]!, code, name: `ZZ dept ${code}` }, select: { id: true } })).id;
}
type P = { id: string; scheme: string; school: string };
async function programme(school: string, in_: string, code: string, intake: number, o: { level?: string; years?: number; regulator?: string; stream?: string; name?: string } = {}): Promise<P> {
  const schoolId = schools[school]!;
  const p = (await db.programme.create({ data: { schoolId, departmentId: dept[in_]!, code, name: o.name ?? `ZZ course ${code}`, level: o.level ?? "UG", durationYears: o.years ?? 4, intake, regulator: o.regulator ?? "AICTE", stream: o.stream ?? "ENGINEERING" }, select: { id: true } })).id;
  return { id: p, school: schoolId, scheme: (await db.scheme.create({ data: { schoolId, programmeId: p, name: `ZZ scheme ${code}`, effectiveYear: 2016 }, select: { id: true } })).id };
}
async function admit(p: P, year: number, count: number) {
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id() }));
  await db.user.createMany({ data: rows.map((r) => ({ id: r.user, name: "ZZ Norms student", email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId: p.school, role: "STUDENT", status: "ACTIVE", joinedAt: new Date(`${year}-07-15T00:00:00Z`) })) });
  await db.studentProgramme.createMany({ data: rows.map((r) => ({ schoolId: p.school, studentMembershipId: r.membership, programmeId: p.id, schemeId: p.scheme, entryYear: year, yearOfStudy: Math.min(4, 2026 - year + 1) })) });
}
async function teacher(school: string, key: string, in_: string | null, rank: string | null, o: { appointment?: string; joined?: string; left?: string } = {}) {
  const m = await person(school, key, "FACULTY", o.joined, o.left);
  if (in_) await db.departmentFaculty.create({ data: { schoolId: schools[school]!, departmentId: dept[in_]!, membershipId: m } });
  if (rank) await db.facultyRecord.create({ data: { schoolId: schools[school]!, membershipId: m, designation: rank, appointment: o.appointment ?? "REGULAR", highestQualification: "PG" } });
}
const letter = async (school: string, data: Record<string, unknown>) => (await db.collegeApproval.create({ data: { schoolId: schools[school]!, kind: "COUNCIL_YEARLY", body: "AICTE", state: "GRANTED", createdByUserId: people.office!.user.id, ...data } as never, select: { id: true } })).id;
async function college(key: string, kind = "COLLEGE") {
  schools[key] = (await db.school.create({ data: { name: `ZZ Gap norms ${key} ${STAMP}`, slug: `zz-gap-norms-${key}-${STAMP}`, code: `ZGN${key.slice(0, 2).toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-norms-${key}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
  if (kind !== "SCHOOL") await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: schools[key]!, module })) });
}

const ids: Record<string, string> = {};
const course: Record<string, P> = {};
const at = (iso: string) => vi.setSystemTime(new Date(iso));
const NOW = "2026-12-23T06:00:00.000Z";

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  for (const [k, kind] of [["main", "COLLEGE"], ["mixed", "COLLEGE"], ["plain", "COLLEGE"], ["school", "SCHOOL"]] as const) await college(k, kind);
  await person("main", "office", "ADMIN");
  await person("main", "iqac", "IQAC");
  await person("main", "principal", "PRINCIPAL");
  await db.facultyRecord.create({ data: { schoolId: schools.main!, membershipId: people.principal!.membershipId!, designation: "PROFESSOR", appointment: "REGULAR", highestQualification: "PHD" } });
  await person("main", "accounts", "ACCOUNTS");
  await person("mixed", "mixedOffice", "ADMIN");
  await person("plain", "plainOffice", "ADMIN");
  await person("school", "schoolOffice", "ADMIN");

  // The plan's own college: a four-year B.E. of 90 seats, 360 in all, so 18 teachers, 2, 4 and 12 by rank.
  for (const c of ["COMP", "MATHS"]) await department("main", c);
  course.BECOMP = await programme("main", "COMP", "BECOMP", 90);
  for (const y of [2023, 2024, 2025, 2026]) await admit(course.BECOMP, y, 90);
  await teacher("main", "prof1", "COMP", "PROFESSOR");
  for (let i = 1; i <= 3; i += 1) await teacher("main", `assoc${i}`, "COMP", "ASSOCIATE_PROFESSOR");
  for (let i = 1; i <= 9; i += 1) await teacher("main", `asst${i}`, "COMP", "ASSISTANT_PROFESSOR");
  await teacher("main", "maths", "MATHS", "ASSISTANT_PROFESSOR");
  // Here from June to 30 September 2026, and one who came in November: both count for the session, with their dates.
  await teacher("main", "gone", "COMP", "ASSISTANT_PROFESSOR", { left: "2026-09-30" });
  await db.facultyRecord.updateMany({ where: { schoolId: schools.main!, membershipId: people.asst9!.membershipId! }, data: { appointment: "CONTRACT", joinedOn: "2026-11-02" } });
  // Left the year before: not of this session.
  await teacher("main", "before", "COMP", "PROFESSOR", { left: "2026-03-31" });
  await teacher("main", "partTimer", "COMP", "ASSISTANT_PROFESSOR", { appointment: "PART_TIME" });
  for (let i = 1; i <= 3; i += 1) await teacher("main", `practice${i}`, "COMP", "VISITING_FACULTY", { appointment: "VISITING" });
  ids.application = await letter("main", { state: "APPLIED", appliedOn: "2026-12-10", fromSession: 2027, toSession: 2027 });
  ids.thisYear = await letter("main", { letterNumber: "ZZ/AICTE/1", letterDate: "2026-05-20", fromSession: 2026, toSession: 2026 });
  await letter("main", { kind: "FIRE_SAFETY", body: "FIRE", title: "Main building", letterDate: "2025-08-01", validUntil: "2026-08-01" });
  ids.lab = await letter("main", { kind: "FIRE_SAFETY", body: "FIRE", title: "Laboratory block", letterDate: "2026-08-01", validUntil: "2027-08-01" });
  ids.filing = (await db.collegeFiling.create({ data: { schoolId: schools.main!, kind: "MANDATORY_DISCLOSURE", year: 2026, format: "PDF", body: "{}", hash: "zz", figuresJson: "{}", status: "DRAFT", generatedByUserId: people.office!.user.id, generatedAt: new Date() } as never, select: { id: true } })).id;
  await db.accreditationCycle.create({ data: { schoolId: schools.main!, framework: "RAF_UNIVERSITY", institutionType: "AFFILIATED_UG", windowFrom: "2021-06-01", windowTo: "2026-05-31", status: "OPEN", enteredJson: JSON.stringify({ COMPUTERS: { value: 30, evidenceFileId: null } }) } as never });

  // A department with a B.E., an M.Tech, an MCA and a B.Sc. of the UGC; one full, one three years half full, one nearly empty.
  for (const c of ["MIX", "HALF", "CIV", "BSCD"]) await department("mixed", c);
  course.BEMECH = await programme("mixed", "MIX", "BEMECH", 60);
  await programme("mixed", "MIX", "MTECH", 18, { level: "PG", years: 2 });
  course.BSCMAT = await programme("mixed", "MIX", "BSCMAT", 60, { years: 3, regulator: "UGC", stream: "SCIENCE" });
  await admit(course.BSCMAT, 2026, 21);
  course.BEHALF = await programme("mixed", "HALF", "BEHALF", 60);
  for (const y of [2023, 2024, 2025]) await admit(course.BEHALF, y, 30);
  await admit(course.BEHALF, 2026, 17);
  course.BECIV = await programme("mixed", "CIV", "BECIV", 60);
  for (const y of [2021, 2022, 2023, 2024, 2025]) await admit(course.BECIV, y, 5);
  await admit(course.BECIV, 2026, 18);
  await teacher("mixed", "scientist", "BSCD", "PROFESSOR");
  await teacher("mixed", "mechanic", "MIX", "ASSOCIATE_PROFESSOR");
  await programme("mixed", "BSCD", "BSCPHY", 60, { years: 3, regulator: "UGC", stream: "SCIENCE" });
  await programme("mixed", "MIX", "BHMCT", 60, { stream: "HOTEL_MANAGEMENT" });
  await programme("mixed", "MIX", "PGDM", 60, { level: "DIPLOMA", years: 2, stream: "MANAGEMENT" });
  course.MCA = await programme("mixed", "MIX", "MCA", 60, { level: "PG", years: 2, stream: "MANAGEMENT", name: "ZZ Master of Computer Applications" });
  await admit(course.MCA, 2026, 10);

  await department("plain", "ARTS");
  await programme("plain", "ARTS", "BA", 60, { years: 3, regulator: "UGC", stream: "ARTS" });
}, 240_000);
afterAll(async () => {
  vi.useRealTimers();
  const mine = Object.values(schools);
  if (mine.length) await db.school.deleteMany({ where: { id: { in: mine } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 600_000);

const sheet = (key: string, session?: number) => aicteSheet(people[key]!, session === undefined ? {} : { session });
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");
const make = (key: string, over: Partial<AictePoints> & { codes: string[] }) => aictePoints(people[key]!, aictePointsSchema.parse({ session: 2026, ...over }));
const pointsOf = (school: string) => db.collegeApprovalPoint.findMany({ where: { schoolId: schools[school]! }, orderBy: { createdAt: "asc" } });
async function draw(node: React.ReactNode): Promise<string> {
  let out = "";
  await new Promise<void>((resolve, reject) => {
    const sink = new Writable({ write(chunk, _, done) { out += String(chunk); done(); } });
    sink.on("finish", resolve);
    const stream = renderToPipeableStream(React.createElement(ToastProvider, null, node), { onAllReady: () => stream.pipe(sink), onError: reject });
  });
  return out.replaceAll("<!-- -->", "");
}
const page = async (key: string, session?: string) => {
  who.ctx = people[key];
  const { default: Page } = await import("@/app/(app)/admin/approvals/aicte/page");
  return draw(await Page({ searchParams: Promise.resolve(session ? { session } : {}) }));
};
const door = async (key: string, method: "GET" | "POST", path: string, body?: unknown) => {
  who.ctx = people[key];
  const route = (path.includes("/export") ? await import("@/app/api/v1/approvals/aicte/export/route") : await import("@/app/api/v1/approvals/aicte/route")) as Record<string, (r: Request) => Promise<Response>>;
  return route[method]!(new Request(`http://localhost${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
};

describe("the norms, by the plan's numbers", () => {
  const ug = (seatsOfAllYears: number, admitted: number | null) => aicteTeachersNeeded({ field: "ENGINEERING", level: "UG", seatsOfAllYears, lastThreeYears: admitted === null ? null : [300, 300, 300].map((seats) => ({ seats, admitted })) })!;
  it("1,200 seats at 20 are 60 teachers, 45 where half of the seats or fewer were filled", () => {
    expect([ug(1200, 175).teachers, ug(1200, 150).teachers, ug(1200, 130).teachers, ug(1200, null).teachers]).toEqual([60, 45, 45, 60]);
  });
  it("two of three professors of practice count beside 18, and 17 of 60 is under the line while 18 is not", () => {
    expect(aicteAdjunctsCounted("ENGINEERING", 3, 18)).toBe(2);
    expect([aicteFewAdmissions(17, 60), aicteFewAdmissions(18, 60)]).toEqual([true, false]);
  });
  it("360, 300 and 150 students ask 36, 30 and 20 computers", () => {
    expect([360, 300, 150].map((students) => aicteComputersNeeded([{ field: "ENGINEERING", level: "UG", students }]).computers)).toEqual([36, 30, 20]);
  });
});

describe("the sheet of a session", () => {
  it("360 seats ask 18 teachers, 2, 4 and 12 by rank; a college with 1, 3 and 11 is short 1, 1 and 1", async () => {
    const s = aicteSheetSchema.parse(await sheet("office"));
    expect(s.session).toBe(2026);
    expect(s.teachers.ranks).toEqual([
      { rank: "PROFESSOR", needed: 2, there: 1, standIn: 0, short: 1 },
      { rank: "ASSOCIATE_PROFESSOR", needed: 4, there: 3, standIn: 0, short: 1 },
      { rank: "ASSISTANT_PROFESSOR", needed: 12, there: 11, standIn: 0, short: 1 },
    ]);
    expect(s.departments).toMatchObject([{ code: "COMP", needed: 18, there: 16, others: 0, courses: [{ seats: 360, seatsPerTeacher: 20, exact: 18, teachers: 18, quarterFewer: false }] }]);
    expect(s.shortfalls.map((x) => x.code)).toEqual(["PAPER:FIRE_SAFETY:Main building", "PAPER:OCCUPANCY", "RANK:PROFESSOR", "RANK:ASSOCIATE_PROFESSOR", "RANK:ASSISTANT_PROFESSOR", "COMPUTERS"]);
    expect(s.shortfalls[2]!.text).toBe("AICTE 2026-27, Professor: 1 short, 2 asked and 1 there");
  });
  it("two of the three visiting teachers count and the one left out is said; the principal, a part-timer and one who left the year before do not", async () => {
    const { teachers } = await sheet("office");
    expect(teachers).toMatchObject({ needed: 18, fullTime: 15, visiting: 3, visitingCounted: 2, visitingLeftOut: 1, counted: 17, short: 1, partTime: 1, unplaced: 1, noRank: 0 });
    expect(teachers.principals).toEqual([names.principal]);
  });
  it("associate professors above their own number stand for missing professors, never for assistants", async () => {
    const three = ["asst1", "asst2", "asst3"].map((k) => people[k]!.membershipId!);
    await db.facultyRecord.updateMany({ where: { membershipId: { in: three } }, data: { designation: "ASSOCIATE_PROFESSOR" } });
    const s = await sheet("office");
    expect(s.teachers.ranks.map((r) => [r.needed, r.there, r.standIn, r.short])).toEqual([[2, 1, 1, 0], [4, 6, 0, 0], [12, 8, 0, 4]]);
    expect(s.shortfalls.map((x) => x.code)).not.toContain("RANK:PROFESSOR");
    // A rank not on record counts in the total alone.
    await db.facultyRecord.updateMany({ where: { membershipId: { in: three } }, data: { designation: "LECTURER" } });
    expect((await sheet("office")).teachers).toMatchObject({ noRank: 3, fullTime: 15, short: 1 });
    await db.facultyRecord.updateMany({ where: { membershipId: { in: three } }, data: { designation: "ASSISTANT_PROFESSOR" } });
  });
  it("a teacher of part of the year counts and is named with the dates", async () => {
    expect((await sheet("office")).teachers.partOfYear).toEqual(expect.arrayContaining([{ name: names.gone, joinedOn: null, leftOn: "2026-09-30" }, { name: names.asst9, joinedOn: "2026-11-02", leftOn: null }]));
    expect((await sheet("office")).teachers.partOfYear).toHaveLength(2);
  });
  it("the papers are the register's: one ended, one in force, one not on file, and the structural one asked only of an old building", async () => {
    const s = await sheet("office");
    expect(s.papers.map((p) => [p.kind, p.title, p.standing, p.onlyOld])).toEqual(expect.arrayContaining([["FIRE_SAFETY", "Main building", "ENDED", false], ["FIRE_SAFETY", "Laboratory block", "IN_FORCE", false], ["OCCUPANCY", "", "NOT_ON_FILE", false], ["STRUCTURAL", "", "NOT_ON_FILE", true]]));
    expect(s.approval).toMatchObject({ standing: "IN_FORCE", letterId: ids.thisYear });
    const old = await letter("main", { kind: "STRUCTURAL", body: "OTHER", title: "", letterDate: "2020-01-01", validUntil: "2025-01-01" });
    expect((await sheet("office")).shortfalls.map((x) => x.code)).toContain("PAPER:STRUCTURAL");
    await db.collegeApproval.delete({ where: { id: old } });
  });
  it("360 students ask 36 computers against the 30 typed; none typed is said, and is not called short", async () => {
    expect((await sheet("office")).computers).toMatchObject({ needed: 36, there: 30, short: 6, students: 360, typedFor: { from: "2021-06-01", to: "2026-05-31" } });
    const untyped = await sheet("mixedOffice");
    expect(untyped.computers).toMatchObject({ there: null, short: null, typedFor: null });
    expect(untyped.shortfalls.map((x) => x.code)).not.toContain("COMPUTERS");
  });
  it("a master's in computer applications asks a computer for four students, and an MBA's six is not used", async () => {
    expect((await sheet("mixedOffice")).computers.courses.find((c) => c.code === "MCA")).toEqual({ code: "MCA", students: 10, studentsPerComputer: 4 });
  });
  it("17 of 60 is 28.3 % and under the line, 18 is not; five years under it are counted back to where they began", async () => {
    const s = await sheet("mixedOffice");
    const of = (code: string) => s.courses.find((c) => c.code === code)!;
    expect(of("BEHALF")).toMatchObject({ seats: 60, admitted: 17, percent: 28.3, few: true, fewYears: 1 });
    expect(of("BECIV")).toMatchObject({ admitted: 18, percent: 30, few: false, fewYears: 0 });
    const last = (await sheet("mixedOffice", 2025)).courses.find((c) => c.code === "BECIV")!;
    expect(last).toMatchObject({ admitted: 5, few: true, fewYears: 5 });
    // Nobody admitted yet to the next session: the years before it still stand, and no percentage is made of a nought.
    expect((await sheet("office", 2027)).courses[0]).toMatchObject({ admitted: 0, percent: null, few: false, fewYears: 0 });
  });
  it("a supernumerary student is shown apart from the admitted", async () => {
    const round = await db.admissionRound.create({ data: { schoolId: schools.main!, name: "ZZ round", kind: "INSTITUTE", intakeYear: 2026, opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date("2026-07-31T00:00:00Z") } as never, select: { id: true } });
    await db.collegeApplication.create({ data: { schoolId: schools.main!, roundId: round.id, programmeId: course.BECOMP!.id, number: 1, applicantName: "ZZ Norms applicant", category: "OPEN", quota: "INSTITUTE", status: "ADMITTED", supernumeraryAt: new Date() } as never });
    expect((await sheet("office")).courses[0]).toMatchObject({ code: "BECOMP", seats: 90, seatsFrom: "typed", supernumerary: 1 });
  });
  it("a college with no programme under AICTE is told so, and nothing is short", async () => {
    const s = await sheet("plainOffice");
    expect([s.underAicte, s.shortfalls, s.papers]).toEqual([false, [], []]);
    expect(await page("plainOffice")).toContain("No programme under AICTE in 2026-27");
  });
});

describe("one figure for one set of seats", () => {
  it("the teachers a department needs are the load page's, in a department of several councils too", async () => {
    for (const [key, school] of [["office", "main"], ["mixedOffice", "mixed"]] as const) {
      const s = await sheet(key);
      const { ratios } = await academics.loadAndRatios(schools[school]!, null as never, await academics.academicsSettings(schools[school]!));
      expect(s.departments.length).toBeGreaterThan(0);
      for (const d of s.departments) {
        const load = ratios.find((r) => r.departmentId === d.departmentId)!;
        expect([d.code, d.needed]).toEqual([d.code, load.needed]);
      }
      expect(s.teachers.needed).toBe(s.departments.reduce((n, d) => n + d.needed, 0));
    }
  });
  it("240 seats half filled ask a quarter fewer, 9 of 12, and the other councils' programmes add theirs", async () => {
    const s = await sheet("mixedOffice");
    const of = (code: string) => s.departments.find((d) => d.code === code)!;
    expect(of("HALF")).toMatchObject({ needed: 9, courses: [{ exact: 9, quarterFewer: true, filledPercent: 50 }] });
    // B.E. 240 at 20 are 12, M.Tech 36 at 12 are 3, MCA 120 at 20 are 6, and 21 B.Sc. students ask 2 at the college's own number.
    expect(of("MIX")).toMatchObject({ others: 2, needed: 23, there: 1 });
    // A diploma in management has no row in AICTE's table either, and is named with the other.
    expect(s.notCompared.map((c) => c.code)).toEqual(["BHMCT", "PGDM"]);
    // The physicist's department has programmes, none of them AICTE's: that professor is not one of these.
    expect(s.departments.map((d) => d.code)).toEqual(["CIV", "HALF", "MIX"]);
    expect(s.teachers).toMatchObject({ fullTime: 1, unplaced: 0, elsewhere: 1 });
    expect(await page("mixedOffice")).toContain("In departments none of whose programmes is compared here, and not counted: 1.");
  });
});

describe("a shortfall made a point", () => {
  it("under the letter chosen, for whoever is named, who is told; pressed again, at once or on another day, it stays one", async () => {
    const codes = ["RANK:PROFESSOR", "COMPUTERS"];
    const under = { approvalId: ids.application!, dueOn: "2027-01-20", ownerMembershipId: people.assoc1!.membershipId! };
    expect(await Promise.all([make("office", { codes, ...under }), make("iqac", { codes, ...under })]).then((x) => x.map((y) => y.added).sort())).toEqual([0, 2]);
    at("2026-12-24T06:00:00.000Z");
    who.locale = "mr";
    // Fewer computers since, and another language: the same shortfall still.
    await db.accreditationCycle.updateMany({ where: { schoolId: schools.main! }, data: { enteredJson: JSON.stringify({ COMPUTERS: { value: 28, evidenceFileId: null } }) } });
    expect(await make("office", { codes, ...under })).toEqual({ added: 0, standing: 2 });
    who.locale = "en";
    at(NOW);
    const rows = await pointsOf("main");
    expect(rows.map((r) => [r.kind, r.approvalId, r.text, r.receivedOn, r.dueOn, r.ownerMembershipId])).toEqual([
      ["SHORTFALL", ids.application, "AICTE 2026-27, Professor: 1 short, 2 asked and 1 there", "2026-12-23", "2027-01-20", people.assoc1!.membershipId],
      ["SHORTFALL", ids.application, "AICTE 2026-27, computers for students: 6 short, 36 asked and 30 there", "2026-12-23", "2027-01-20", people.assoc1!.membershipId],
    ]);
    expect(await db.notification.count({ where: { userId: people.assoc1!.user.id } })).toBe(1);
    const s = await sheet("office");
    expect(s.shortfalls.filter((x) => x.pointId).map((x) => [x.code, x.pointId])).toEqual([["RANK:PROFESSOR", rows[0]!.id], ["COMPUTERS", rows[1]!.id]]);
  });
  it("two people at once under different letters make one point, as the page calls it a point wherever it stands", async () => {
    const codes = ["PAPER:OCCUPANCY"];
    const done = await Promise.all([make("office", { codes, approvalId: ids.application! }), make("iqac", { codes, filingId: ids.filing! })]);
    expect(done.map((x) => x.added).sort()).toEqual([0, 1]);
    expect(await make("office", { codes, approvalId: ids.thisYear! })).toEqual({ added: 0, standing: 1 });
    const made = (await pointsOf("main")).filter((p) => p.text.includes("ccupancy"));
    expect(made).toHaveLength(1);
    // Closed, it may be asked again.
    await db.collegeApprovalPoint.update({ where: { id: made[0]!.id }, data: { closedOn: "2026-12-23", result: "ACCEPTED" } });
    expect(await make("office", { codes, approvalId: ids.thisYear! })).toEqual({ added: 1, standing: 0 });
  });
  it("under a return, by the page's own button; nothing ticked is refused in words", async () => {
    const { aictePointsAction } = await import("@/app/(app)/admin/approvals/aicte/actions");
    who.ctx = people.iqac;
    const form = new FormData();
    form.set("session", "2026");
    form.set("under", `filingId:${ids.filing}`);
    expect(await aictePointsAction(FORM_IDLE, form)).toMatchObject({ ok: false, message: "Tick at least one line." });
    form.append("codes", "RANK:ASSISTANT_PROFESSOR");
    expect(await aictePointsAction(FORM_IDLE, form)).toMatchObject({ ok: true, message: "1 point added." });
    expect(await aictePointsAction(FORM_IDLE, form)).toMatchObject({ ok: true, note: "1 point was already there and was left as it is." });
    // The occupancy paper of the case before stands under this filing or under the application, whichever of the two presses came first.
    expect((await pointsOf("main")).filter((p) => p.filingId === ids.filing && !p.text.includes("ccupancy"))).toHaveLength(1);
  });
  it("a line no longer short, another college's letter, no letter at all and a principal's press are refused", async () => {
    expect(await refusal(make("office", { codes: ["TEACHERS"], approvalId: ids.application! }))).toBe("aicteSheet.refuseGone");
    expect(await refusal(make("mixedOffice", { codes: ["RANK:PROFESSOR"], approvalId: ids.application! }))).toBe("approvalPoints.refuseParent");
    expect(aictePointsSchema.safeParse({ session: 2026, codes: ["COMPUTERS"] }).success).toBe(false);
    expect(aictePointsSchema.safeParse({ session: 2026, codes: ["COMPUTERS"], approvalId: ids.application, filingId: ids.filing }).success).toBe(false);
    expect(await refusal(make("principal", { codes: ["RANK:ASSOCIATE_PROFESSOR"], approvalId: ids.application! }))).not.toBe("taken");
    expect(await pointsOf("mixed")).toEqual([]);
  });
});

describe("the page, the doors and the papers", () => {
  it("the page says whose reckoning it is, which edition its numbers are from, and offers this session's own letter", async () => {
    const html = await page("office");
    for (const words of ["Working sheet for AICTE", "This is not a form of AICTE but the college&#x27;s own reckoning for one session", "AICTE Approval Process Handbook 2024-25 to 2026-27", "Visiting teachers: 2 of 3 counted, 1 left out.", `${names.gone}: left 30/09/2026`, "BECOMP: seats 360, one teacher to 20, so 18.", `${names.asst9}: joined 02/11/2026`, "100 %", "Make these points"]) expect(html).toContain(words);
    expect(html).toMatch(new RegExp(`<option value="approvalId:${ids.thisYear}" selected`));
    expect(await page("office", "2027")).toContain("It does not cover 2027-28");
    expect(await page("office", "2027")).toMatch(new RegExp(`<option value="approvalId:${ids.application}" selected`));
  });
  it("the principal reads the shortfalls and has no button; the page reads in Hindi and Marathi", async () => {
    const html = await page("principal");
    expect(html).toContain("AICTE 2026-27, Associate professor: 1 short, 4 asked and 3 there");
    expect(html).not.toContain("Make these points");
    for (const locale of ["hi", "mr"] as const) {
      who.locale = locale;
      expect(await page("office")).toContain(translator(locale)("aicteSheet.makePoints"));
    }
    who.locale = "en";
  });
  it("the register's own bar links to it only where AICTE is one of its councils; every college's line on apprenticeship goes to where the rank is typed", async () => {
    const { default: Register } = await import("@/app/(app)/admin/approvals/page");
    const seen = async (key: string) => { who.ctx = people[key]; return (await draw(await Register({ searchParams: Promise.resolve({}) }))).includes('"/admin/approvals/aicte"'); };
    expect([await seen("office"), await seen("plainOffice")]).toEqual([true, false]);
  });
  it("the doors answer the same sheet, and refuse other staff, a school and an empty body", async () => {
    const got = await door("principal", "GET", "/api/v1/approvals/aicte?session=2026");
    expect(got.status).toBe(200);
    expect(aicteSheetSchema.parse(await got.json())).toEqual(await sheet("principal"));
    expect((await door("accounts", "GET", "/api/v1/approvals/aicte")).status).toBe(403);
    expect((await door("principal", "POST", "/api/v1/approvals/aicte", {})).status).toBe(403);
    expect((await door("office", "POST", "/api/v1/approvals/aicte", {})).status).toBe(422);
    expect((await door("schoolOffice", "GET", "/api/v1/approvals/aicte")).status).toBeGreaterThanOrEqual(403);
    // The sheet refuses by itself too, and so does its download; another college's office reads its own and no name of this one.
    for (const key of ["accounts", "prof1", "schoolOffice"]) expect([key, await refusal(sheet(key)), await refusal(aicteSheetFile(people[key]!, { format: "csv" }))]).not.toContain("taken");
    expect((await door("prof1", "GET", "/api/v1/approvals/aicte/export")).status).toBe(403);
    expect(JSON.stringify(await sheet("mixedOffice"))).not.toContain(names.gone);
    const put = await door("office", "POST", "/api/v1/approvals/aicte", { session: 2026, codes: ["RANK:ASSOCIATE_PROFESSOR"], approvalId: ids.thisYear });
    expect(put.status).toBe(200);
    expect(aicteSheetSchema.parse(await put.json()).shortfalls.find((x) => x.code === "RANK:ASSOCIATE_PROFESSOR")!.pointId).toBeTruthy();
    expect(ENDPOINTS.filter((e) => e.path.startsWith("/api/v1/approvals/aicte")).map((e) => `${e.method} ${e.path} ${(e.access as string[]).join()}`)).toEqual(["GET /api/v1/approvals/aicte ADMIN,IQAC,PRINCIPAL", "POST /api/v1/approvals/aicte ADMIN,IQAC", "POST /api/v1/approvals/aicte/typed ADMIN,IQAC", "GET /api/v1/approvals/aicte/export ADMIN,IQAC,PRINCIPAL"]);
  });
  it("the PDF and the spreadsheet carry the page's figures, and the download is on the record", async () => {
    const pdf = await door("office", "GET", "/api/v1/approvals/aicte/export?session=2026");
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    const file = await aicteSheetFile(people.office!, { session: 2026, format: "csv" });
    if (!("csv" in file)) throw new Error("no spreadsheet");
    const s = await sheet("office");
    expect(file.csv).toContain("AICTE Approval Process Handbook 2024-25 to 2026-27");
    for (const r of s.teachers.ranks) expect(file.csv).toContain(`,${r.needed},${r.there},${r.short},`);
    for (const x of s.shortfalls) expect(file.csv).toContain(x.text);
    expect(file.csv).toContain("AICTE's approval for 2026-27");
    expect(file.csv).toContain(names.gone);
    expect((await door("office", "GET", "/api/v1/approvals/aicte/export?format=xlsx")).headers.get("content-type")).toContain("spreadsheetml");
    expect(await db.auditLog.count({ where: { schoolId: schools.main!, action: "approvals.aicteSheet" } })).toBe(3);
  });
});
