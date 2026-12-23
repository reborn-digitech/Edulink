/**
 * Weekly teaching hours by rank, and teachers against approved seats (the piece "load", 23 December 2026):
 *
 *   NBA-08  An assistant professor is asked 16 hours, an associate or a professor 14; two hours less for a head and for a
 *           teacher the office marked as having other duties, which are never named. No rank: the college's own band.
 *   NBA-07  A course under AICTE asks teachers by its approved seats of all years, a quarter fewer where three years'
 *           admissions were half of them or less; every other course reads the college's own number of students.
 *
 * One rule feeds the office's page, the head's, the principal's, the teacher's own and the two phone doors. One scratch
 * ZZ college of this suite's own, removed by the ids collected here. The clock stands at 23 December 2026.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { Writable } from "node:stream";
import { renderToPipeableStream } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { APPROVED_SEATS_KIND, facultyHomeSchema, hodHomeSchema, offeringsSchema } from "@edulink/contracts";
import { translator } from "@/lib/i18n/dictionary";
import * as academics from "@/lib/academics";
import { facultyHome, hodHome } from "@/lib/academics-homes";
import { aicteFieldOf, hoursCouncilOf, loadState } from "@/lib/academics-rules";
import { principalCollege } from "@/lib/college-principal";
import type { ActiveContext } from "@/lib/session";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/lib/i18n/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n/server")>()), getT: async () => translator("en"), getLocale: async () => "en" }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
// Cards of other pieces, each with reads of its own: only the load and the ratio are looked at here.
vi.mock("@/components/college/duty-cards", () => ({ DutyCards: () => null }));
vi.mock("@/components/iqac/nba-card", () => ({ NbaCard: () => null }));

vi.stubGlobal("React", React);
const db = new PrismaClient();
const STAMP = Date.now();
const NOW = new Date("2026-12-23T06:00:00.000Z");
const users: string[] = [];
let school = "";
let term = "";
const id = () => `c${randomUUID().replaceAll("-", "").slice(0, 24)}`;
const ctxOf = (role: string, membershipId: string, user: string) => ({ sessionId: "zz", membershipId, schoolId: school, role, user: { id: user, name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperAdmin: false } }) as unknown as ActiveContext;
const people: Record<string, ActiveContext> = {};
async function person(key: string, role: string): Promise<string> {
  const user = id();
  await db.user.create({ data: { id: user, name: `ZZ Load ${key}`, email: `${user}@test.invalid`, prefs: "{}" } });
  users.push(user);
  const m = (await db.membership.create({ data: { userId: user, schoolId: school, role, status: "ACTIVE" }, select: { id: true } })).id;
  people[key] = ctxOf(role, m, user);
  return m;
}
const dept: Record<string, string> = {};
const course: Record<string, string> = {};
async function department(code: string) {
  dept[code] = (await db.department.create({ data: { schoolId: school, code, name: `ZZ ${code}` }, select: { id: true } })).id;
}
type P = { id: string; scheme: string };
async function programme(in_: string, code: string, o: { level?: string; years?: number; intake: number; regulator: string; stream: string | null }): Promise<P> {
  const p = (await db.programme.create({ data: { schoolId: school, departmentId: dept[in_]!, code, name: `ZZ ${code}`, level: o.level ?? "UG", durationYears: o.years ?? 4, intake: o.intake, regulator: o.regulator, stream: o.stream }, select: { id: true } })).id;
  const scheme = (await db.scheme.create({ data: { schoolId: school, programmeId: p, name: `ZZ scheme ${code}`, effectiveYear: 2020 }, select: { id: true } })).id;
  course[code] = (await db.course.create({ data: { schoolId: school, schemeId: scheme, code: `${code}1`, name: `ZZ course ${code}`, kind: "CORE", semester: 1 } as never, select: { id: true } })).id;
  return { id: p, scheme };
}
async function admit(p: P, year: number, count: number) {
  if (!count) return;
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id() }));
  await db.user.createMany({ data: rows.map((r) => ({ id: r.user, name: "ZZ Load student", email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId: school, role: "STUDENT", status: "ACTIVE" })) });
  await db.studentProgramme.createMany({ data: rows.map((r) => ({ schoolId: school, studentMembershipId: r.membership, programmeId: p.id, schemeId: p.scheme, entryYear: year, yearOfStudy: 2026 - year + 1 })) });
}
type T = { rank?: string; hours?: number; duties?: boolean; teaches?: string; role?: string };
async function teacher(key: string, in_: string | null, o: T = {}) {
  const m = await person(key, o.role ?? "FACULTY");
  if (in_) await db.departmentFaculty.create({ data: { schoolId: school, departmentId: dept[in_]!, membershipId: m } });
  if (o.role === "HOD" && in_) await db.department.update({ where: { id: dept[in_]! }, data: { hodMembershipId: m } });
  if (o.rank) await db.facultyRecord.create({ data: { schoolId: school, membershipId: m, designation: o.rank, appointment: "REGULAR", highestQualification: "PG", loadRelief: o.duties ?? null } });
  if (o.hours) await db.courseOffering.create({ data: { schoolId: school, termId: term, courseId: course[o.teaches!]!, facultyMembershipId: m, lectureHours: o.hours, tutorialHours: 0, practicalHours: 0 } });
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  school = (await db.school.create({ data: { name: `ZZ Gap load ${STAMP}`, slug: `zz-gap-load-${STAMP}`, code: `ZGLD${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-load-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", streamsJson: JSON.stringify(["SCIENCE", "MANAGEMENT", "ENGINEERING", "PHARMACY"]), isTestFixture: true }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: [{ schoolId: school, module: "ACADEMICS" }] });
  term = (await db.academicTerm.create({ data: { schoolId: school, name: "ZZ Odd term", academicYear: "2026–27", startsOn: "2026-07-01", endsOn: "2026-12-31", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-07-31" } as never, select: { id: true } })).id;
  for (const code of ["COMP", "CIVIL", "BSC", "PHARM", "MIXED", "MANY", "NEW", "YOUNG", "BASIC"]) await department(code);
  const E = { regulator: "AICTE", stream: "ENGINEERING" };
  // 240 approved seats and 120 students: 40 of 60 in each of the last three years, then none.
  const comp = await programme("COMP", "BECOMP", { ...E, intake: 60 });
  for (const y of [2023, 2024, 2025]) await admit(comp, y, 40);
  // The same with exactly half of the seats filled every year.
  const civil = await programme("CIVIL", "BECIVIL", { ...E, intake: 60 });
  for (const y of [2023, 2024, 2025, 2026]) await admit(civil, y, 30);
  const bsc = await programme("BSC", "BSCPHY", { intake: 60, years: 3, regulator: "UGC", stream: "SCIENCE" });
  await admit(bsc, 2026, 21);
  await programme("PHARM", "BPHARM", { intake: 60, regulator: "PCI", stream: "PHARMACY" });
  // A B.E. of 60 seats with an M.Tech of 18, and a B.Sc. of 21 students beside them.
  await programme("MIXED", "BEMECH", { ...E, intake: 60 });
  await programme("MIXED", "MTECH", { ...E, intake: 18, level: "PG", years: 2 });
  await admit(await programme("MIXED", "BSCMAT", { intake: 60, years: 3, regulator: "UGC", stream: "SCIENCE" }), 2026, 21);
  // Management: 25 seats a teacher for the BBA, 20 for the MBA.
  await programme("MANY", "BBA", { intake: 60, years: 3, regulator: "AICTE", stream: "MANAGEMENT" });
  await programme("MANY", "MBA", { intake: 60, years: 2, level: "PG", regulator: "AICTE", stream: "MANAGEMENT" });
  // No number of seats was ever given.
  await admit(await programme("NEW", "BEAI", { ...E, intake: 0 }), 2026, 10);
  await admit(await programme("YOUNG", "BEDATA", { ...E, intake: 60 }), 2026, 60);

  await person("office", "ADMIN");
  await person("principal", "PRINCIPAL");
  await person("student", "STUDENT");
  await teacher("head", "COMP", { role: "HOD", rank: "ASSISTANT_PROFESSOR", hours: 14, teaches: "BECOMP" });
  await teacher("assistant", "COMP", { rank: "ASSISTANT_PROFESSOR", hours: 14, teaches: "BECOMP" });
  await teacher("relieved", "COMP", { rank: "ASSISTANT_PROFESSOR", hours: 14, duties: true, teaches: "BECOMP" });
  await teacher("associate", "COMP", { rank: "ASSOCIATE_PROFESSOR", hours: 14, teaches: "BECOMP" });
  await teacher("noRank", "COMP", { hours: 13, teaches: "BECOMP" });
  await teacher("professor", "COMP", { rank: "PROFESSOR", hours: 19, teaches: "BECOMP" });
  await teacher("lecturer", "COMP", { rank: "LECTURER", hours: 14, teaches: "BECOMP" });
  await teacher("visiting", "COMP", { rank: "VISITING_FACULTY", hours: 4, teaches: "BECOMP" });
  for (let i = 1; i <= 8; i += 1) await teacher(`civil${i}`, "CIVIL", i === 1 ? { role: "HOD" } : {});
  await teacher("science", "BSC", { rank: "ASSISTANT_PROFESSOR", hours: 14, teaches: "BSCPHY" });
  // The Pharmacy Council's hours are 8, 12 and 16: none is held here, so the band stays.
  await teacher("pharmacist", "PHARM", { rank: "PROFESSOR", hours: 14, teaches: "BPHARM" });
  await teacher("idlePharmacist", "PHARM", { rank: "ASSISTANT_PROFESSOR" });
  await teacher("newcomer", "NEW");
  // A department with no programme of its own: judged by the courses taught.
  await teacher("maths", "BASIC", { rank: "ASSISTANT_PROFESSOR", hours: 15, teaches: "BECOMP" });
}, 240_000);
afterAll(async () => {
  vi.useRealTimers();
  if (school) await db.school.deleteMany({ where: { id: school } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 600_000);

const all = () => academics.loadAndRatios(school, term, academics.ACADEMICS_DEFAULTS);
const loadOf = async (key: string) => (await all()).load.find((l) => l.membershipId === people[key]!.membershipId)!;
const ratioOf = async (code: string) => (await all()).ratios.find((r) => r.departmentId === dept[code])!;

describe("NBA-08: weekly teaching hours by rank", () => {
  it("an assistant professor with 14 hours is two short of 16; with other duties marked, in order", async () => {
    expect(await loadOf("assistant")).toMatchObject({ hours: 14, state: "UNDER", norm: 16, short: 2, otherDuties: false });
    expect(await loadOf("relieved")).toMatchObject({ hours: 14, state: "WITHIN", norm: 14, short: 0, otherDuties: true });
  });
  it("a head of department with 14 is in order without a mark, and so is an associate professor", async () => {
    expect(await loadOf("head")).toMatchObject({ state: "WITHIN", norm: 14, short: 0, otherDuties: true });
    expect(await loadOf("associate")).toMatchObject({ state: "WITHIN", norm: 14, short: 0, otherDuties: false });
  });
  it("a teacher named as a department's head is asked two hours less, and a head placed in another department is held to the one they head, on the list as on their own page", async () => {
    await db.department.update({ where: { id: dept.BSC! }, data: { hodMembershipId: people.science!.membershipId } });
    expect(await loadOf("science")).toMatchObject({ hours: 14, state: "WITHIN", norm: 14, otherDuties: true });
    await db.department.update({ where: { id: dept.BSC! }, data: { hodMembershipId: people.idlePharmacist!.membershipId } });
    const { hours, state, norm, short, otherDuties } = await loadOf("idlePharmacist");
    expect({ hours, state, norm }).toEqual({ hours: 0, state: "UNDER", norm: 14 });
    expect((await facultyHome(people.idlePharmacist!)).load).toEqual({ state, norm, short, otherDuties });
    await db.department.update({ where: { id: dept.BSC! }, data: { hodMembershipId: null } });
  });
  it("above the college's most hours a teacher is still over", async () => {
    expect(await loadOf("professor")).toMatchObject({ hours: 19, state: "OVER", norm: 14, short: 0 });
  });
  it("with no rank on record, or one no council names, the college's own band holds as before", async () => {
    for (const [key, hours, state] of [["noRank", 13, "UNDER"], ["lecturer", 14, "WITHIN"], ["visiting", 4, "UNDER"]] as const) {
      const row = await loadOf(key);
      expect([key, row.hours, row.state, row.norm]).toEqual([key, hours, state, null]);
      expect(row).not.toHaveProperty("short");
      expect(row).not.toHaveProperty("otherDuties");
    }
  });
  it("arts and science read the UGC's hours; a council whose hours are not held keeps the band; no programme: the courses taught", async () => {
    expect(await loadOf("science")).toMatchObject({ state: "UNDER", norm: 16, short: 2 });
    expect(await loadOf("pharmacist")).toMatchObject({ hours: 14, state: "WITHIN", norm: null });
    expect(await loadOf("idlePharmacist")).toMatchObject({ hours: 0, state: "UNDER", norm: null });
    expect(await loadOf("maths")).toMatchObject({ hours: 15, state: "UNDER", norm: 16, short: 1 });
  });
  it("the rule alone: a college's low ceiling never makes the council's hours too many, and a principal's six are not lowered", () => {
    const by = (designation: string | null, otherDuties = false) => ({ council: "AICTE" as const, designation, otherDuties });
    expect(loadState(16, { min: 8, max: 12 }, by("ASSISTANT_PROFESSOR"))).toMatchObject({ state: "WITHIN" });
    expect(loadState(17, { min: 8, max: 12 }, by("ASSISTANT_PROFESSOR"))).toMatchObject({ state: "OVER" });
    expect(loadState(6, { min: 14, max: 18 }, by("PRINCIPAL", true))).toEqual({ state: "WITHIN", norm: 6, short: 0, otherDuties: false });
    expect(loadState(14, { min: 14, max: 18 }, by(null, true))).toEqual({ state: "WITHIN", norm: null });
  });
  it("which council: the technical one before the UGC, and none where any course is another council's", () => {
    const p = (regulator: string, stream: string | null = null) => ({ regulator, stream });
    expect(hoursCouncilOf([p("AICTE"), p("UGC")])).toBe("AICTE");
    expect(hoursCouncilOf([p("UGC", "ARTS")])).toBe("UGC");
    expect(hoursCouncilOf([p("AICTE"), p("PCI")])).toBeNull();
    // Pharmacy with AICTE's approval and law under the UGC still answer to a council whose hours are not held.
    expect(hoursCouncilOf([p("AICTE", "PHARMACY")])).toBeNull();
    expect(hoursCouncilOf([p("UGC", "LAW")])).toBeNull();
    expect(hoursCouncilOf([])).toBeNull();
    expect([aicteFieldOf(p("AICTE", "ENGINEERING")), aicteFieldOf(p("AICTE", "MANAGEMENT")), aicteFieldOf(p("UGC", "MANAGEMENT")), aicteFieldOf(p("AICTE", "PHARMACY")), aicteFieldOf(p("AICTE"))]).toEqual(["ENGINEERING", "MANAGEMENT", null, null, null]);
  });
});

describe("NBA-07: teachers against the approved seats", () => {
  /** The seats of a course as the office types them year by year; the answer takes them away again. */
  const seatsTyped = async (code: string, years: Record<number, number>) => {
    const p = (await db.programme.findFirstOrThrow({ where: { schoolId: school, code }, select: { id: true } })).id;
    const made: string[] = [];
    for (const [year, seats] of Object.entries(years)) made.push((await db.filingWorksheet.create({ data: { schoolId: school, kind: APPROVED_SEATS_KIND, year: Number(year), itemsJson: JSON.stringify({ [p]: { seats, letter: null, letterOn: null } }) }, select: { id: true } })).id);
    return () => db.filingWorksheet.deleteMany({ where: { id: { in: made } } });
  };
  it("240 seats and 120 students need 12 teachers; there are 8, so 4 short", async () => {
    expect(await ratioOf("COMP")).toMatchObject({ students: 120, faculty: 8, perFaculty: 15, norm: 20, withinNorm: false, seats: 240, needed: 12, short: 4, quarterFewer: false });
  });
  it("where the three years' admissions were half of the seats, 9 are needed and one is short", async () => {
    expect(await ratioOf("CIVIL")).toMatchObject({ students: 120, faculty: 8, withinNorm: false, seats: 240, needed: 9, short: 1, quarterFewer: true });
  });
  it("a course outside AICTE keeps the college's own number of students, word for word as before", async () => {
    expect(await ratioOf("BSC")).toEqual({ departmentId: dept.BSC, name: "ZZ BSC", students: 21, faculty: 1, perFaculty: 21, norm: 20, withinNorm: false });
  });
  it("a department of several courses adds what each asks: 12, 3 and 2", async () => {
    // 240 at 20 are 12, 36 at 15 are 2.4 and so 3, 21 students at the college's 20 are 2.
    expect(await ratioOf("MIXED")).toMatchObject({ seats: 276, needed: 17, faculty: 0, short: 17, quarterFewer: null });
  });
  it("management is held to its own numbers: 180 seats at 25 and 120 at 20", async () => {
    expect(await ratioOf("MANY")).toMatchObject({ seats: 300, needed: 14, short: 14 });
  });
  it("seats nobody has typed are not read as none: the department is judged by its students", async () => {
    expect(await ratioOf("NEW")).toEqual({ departmentId: dept.NEW, name: "ZZ NEW", students: 10, faculty: 1, perFaculty: 10, norm: 20, withinNorm: true });
  });
  it("the seats are those approved for each year: 60, 60, 120 and 120 are 360", async () => {
    const undo = await seatsTyped("BECOMP", { 2023: 60, 2025: 120 });
    // 18 teachers at 20; but 40 a year are then half of the 60, 60 and 120 seats before this year, so 13.5, which is 14.
    expect(await ratioOf("COMP")).toMatchObject({ seats: 360, needed: 14, short: 6, quarterFewer: true });
    await undo();
  });
  it("a course in its first year has the seats of that year alone, once the office types 0 for the years before", async () => {
    expect(await ratioOf("YOUNG")).toMatchObject({ seats: 240, needed: 12, quarterFewer: null });
    const undo = await seatsTyped("BEDATA", { 2023: 0, 2024: 0, 2025: 0, 2026: 60 });
    expect(await ratioOf("YOUNG")).toMatchObject({ seats: 60, needed: 3, quarterFewer: null });
    await undo();
  });
});

describe("one rule for every page and door", () => {
  const html = async (as: string, page: Promise<{ default: (p: never) => Promise<React.ReactNode> }>) => {
    who.ctx = people[as];
    const { ToastProvider } = await import("@/components/ui/toast");
    const node = React.createElement(ToastProvider, null, await (await page).default({ searchParams: Promise.resolve({}) } as never));
    const markup = await new Promise<string>((done, failed) => {
      let text = "";
      const into = new Writable({ write: (chunk, _, next) => { text += String(chunk); next(); }, final: (next) => { done(text); next(); } });
      const { pipe } = renderToPipeableStream(node, { onAllReady: () => pipe(into), onError: failed });
    });
    return markup.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  };
  it("the teacher's own page and door say the same as the head's list", async () => {
    const home = facultyHomeSchema.parse(await facultyHome(people.assistant!));
    expect(home.load).toEqual({ state: "UNDER", norm: 16, short: 2, otherDuties: false });
    expect(facultyHomeSchema.parse(await facultyHome(people.relieved!)).load).toEqual({ state: "WITHIN", norm: 14, short: 0, otherDuties: true });
    expect(facultyHomeSchema.parse(await facultyHome(people.head!)).load).toMatchObject({ state: "WITHIN", norm: 14 });
    expect(await html("assistant", import("@/app/(app)/faculty/page") as never)).toContain("2 h short of 16");
    const relieved = await html("relieved", import("@/app/(app)/faculty/page") as never);
    expect(relieved).toContain("Within 14–18 h · Other duties");
    expect(await html("noRank", import("@/app/(app)/faculty/page") as never)).toContain("Under 14–18 h");
  });
  it("the head's page and door hold the department's teachers and its seats", async () => {
    const home = hodHomeSchema.parse(await hodHome(people.head!));
    expect(home.load).toHaveLength(8);
    expect(home.load.find((l) => l.membershipId === people.assistant!.membershipId)).toMatchObject({ short: 2, norm: 16 });
    expect(home.ratio).toMatchObject([{ needed: 12, short: 4 }]);
    const text = await html("head", import("@/app/(app)/hod/page") as never);
    expect(text).toContain("2 h short of 16");
    expect(text).toContain("Other duties");
    expect(text).toContain("Approved seats 240 · students 120 · teachers needed 12, counted 8");
    expect(text).toContain("4 short");
    expect(await html("civil1", import("@/app/(app)/hod/page") as never)).toContain("A quarter fewer teachers are asked");
  });
  it("the principal reads the same words as the head", async () => {
    const c = await principalCollege(people.principal!);
    const { load, ratios } = await all();
    expect(c.faculty).toMatchObject({ load, ratios });
    const text = await html("principal", import("@/app/(app)/principal/college/page") as never);
    expect(text).toContain("Approved seats 240 · students 120 · teachers needed 12, counted 8");
    expect(text).toContain("4 short");
    expect(text).toContain("Students: 21 · Faculty: 1 · Students to each: 21");
  });
  it("the office's page shows every department, and says when AICTE's numbers have grown old", async () => {
    const page = () => html("office", import("@/app/(app)/admin/academics/offerings/page") as never);
    const text = await page();
    expect(text).toContain("teachers needed 9, counted 8");
    expect(text).toContain("not all on record");
    expect(text).not.toContain("present handbook");
    vi.setSystemTime(new Date("2027-07-01T06:00:00.000Z"));
    expect(await page()).toContain("present handbook");
    vi.setSystemTime(NOW);
  });
  it("a teacher linked to no department is counted where the faculty record says, on the list as in the councils' returns; a link goes first", async () => {
    await teacher("recordOnly", null, { rank: "ASSISTANT_PROFESSOR" });
    const membershipId = people.recordOnly!.membershipId!;
    try {
      const seen = async () => ({ on: (await loadOf("recordOnly")).departmentId, bsc: (await ratioOf("BSC")).faculty });
      expect(await seen()).toEqual({ on: null, bsc: 1 });
      await db.facultyRecord.update({ where: { membershipId }, data: { departmentId: dept.BSC! } });
      expect(await seen()).toEqual({ on: dept.BSC, bsc: 2 });
      await db.departmentFaculty.create({ data: { schoolId: school, departmentId: dept.BASIC!, membershipId } });
      expect(await seen()).toEqual({ on: dept.BASIC, bsc: 1 });
    } finally {
      await db.membership.delete({ where: { id: membershipId } });
    }
  });
  it("a teacher asking the office's door is told of nobody else's rank or other duties, and a head only of their own department's", async () => {
    const rows = async (key: string) => offeringsSchema.parse(await academics.listOfferings(people[key]!, {})).load;
    const told = (xs: Awaited<ReturnType<typeof rows>>) => xs.filter((l) => l.norm !== undefined || l.short !== undefined || l.otherDuties !== undefined).map((l) => l.membershipId);
    const m = (key: string) => people[key]!.membershipId;
    expect(told(await rows("assistant"))).toEqual([m("assistant")]);
    expect(told(await rows("head")).sort()).toEqual(["head", "assistant", "relieved", "associate", "noRank", "professor", "lecturer", "visiting"].map(m).sort());
    // Two colleagues of the same rank and 14 hours, one with other duties: their rows must not differ by it.
    const seenBy = async (key: string) => (await rows(key)).filter((l) => ["assistant", "relieved"].map(m).includes(l.membershipId)).map((l) => l.state);
    expect(await seenBy("science")).toEqual(["WITHIN", "WITHIN"]);
    expect(new Set(await seenBy("office"))).toEqual(new Set(["UNDER", "WITHIN"]));
    expect(told(await rows("office"))).toHaveLength((await rows("office")).length);
    expect(told(await rows("principal"))).toHaveLength((await rows("office")).length);
  });
  it("others are refused: a student any of it, a teacher the department's page, the office a teacher's own", async () => {
    await expect(academics.listOfferings(people.student!, {})).rejects.toThrow();
    await expect(facultyHome(people.student!)).rejects.toThrow();
    await expect(hodHome(people.assistant!)).rejects.toThrow();
    await expect(facultyHome(people.office!)).rejects.toThrow();
  });
});
