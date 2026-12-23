/**
 * The seats of a college and who filled them, on its accreditation figures and its returns:
 *
 *   EXTRA-Q12  Only the years of a cycle that have begun count.
 *   NAAC-06    Reserved seats set aside once a year, and filled by seats of a reserved kind alone.
 *   RANK-05    A programme's seats are those approved for each year, and the office can type them.
 *   RANK-02    The returns count the student's own category; the accreditation figure counts the seat.
 *
 * Scratch ZZ colleges of this suite's own, one for each fault, removed afterwards by the ids collected here. The clock
 * stands at 23 December 2026, so that the years that have begun do not move with the day the suite runs.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { translator } from "@/lib/i18n/dictionary";
import * as academics from "@/lib/academics";
import { FORM_IDLE } from "@/lib/form-state";
import { gatherFacts, nirfFacts } from "@/lib/iqac-facts";
import { buildFiling, type FilingDocument } from "@/lib/iqac-filings";
import { evaluate } from "@/lib/iqac-rules";
import type { ActiveContext } from "@/lib/session";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast: () => undefined }) }));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), redirect: (to: string) => { throw new Error(`WENT ${to}`); }, usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));

vi.stubGlobal("React", React);
const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const NOW = new Date("2026-12-23T06:00:00.000Z");
const clock = (at: string | Date) => vi.setSystemTime(new Date(at));
const schools: string[] = [];
const users: string[] = [];
const id = () => `zzgse${randomUUID().replaceAll("-", "")}`;
let n = 0;

async function college(name: string): Promise<string> {
  n += 1;
  const s = await db.school.create({ data: { name: `ZZ Gap seats ${name} ${STAMP}`, slug: `zz-gap-seats-${n}-${STAMP}`, code: `ZGSE${n}${TAIL}`, contactEmail: `zz-gap-seats-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "ADMISSIONS", "IQAC"].map((module) => ({ schoolId: s.id, module })) });
  return s.id;
}
async function programme(schoolId: string, code: string, intake: number, durationYears = 3) {
  const departmentId = (await db.department.create({ data: { schoolId, code: `D${code}`, name: `ZZ Department ${code}` }, select: { id: true } })).id;
  const p = (await db.programme.create({ data: { schoolId, departmentId, code, name: `ZZ ${code}`, level: "UG", durationYears, intake, regulator: "UGC" }, select: { id: true } })).id;
  const scheme = (await db.scheme.create({ data: { schoolId, programmeId: p, name: `ZZ scheme ${code}`, effectiveYear: 2020 }, select: { id: true } })).id;
  return { id: p, scheme, departmentId };
}
type Student = { year?: number; yearOfStudy?: number; seatKind?: string | null; feeGroup?: string; status?: string; category?: string | null; gender?: string | null };
async function admit(schoolId: string, p: { id: string; scheme: string }, count: number, o: Student = {}) {
  const year = o.year ?? 2026;
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id() }));
  await db.user.createMany({ data: rows.map((r, i) => ({ id: r.user, name: `ZZ Gap seats ${year} ${i + 1}`, email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId, role: "STUDENT", status: "ACTIVE" })) });
  await db.studentProgramme.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, programmeId: p.id, schemeId: p.scheme, entryYear: year, yearOfStudy: o.yearOfStudy ?? Math.min(3, 2026 - year + 1) })) });
  await db.programmeEnrolment.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, programmeId: p.id, yearOfEntry: year, category: o.feeGroup ?? "OPEN", quota: "CAP", status: o.status ?? "ACTIVE", seatKind: o.seatKind === undefined ? "OPEN" : o.seatKind })) });
  await db.pupilRecord.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, gender: o.gender ?? null, category: o.category ?? null })) });
  return rows.map((r) => r.membership);
}
const round = (schoolId: string, kind: string, seats: Record<string, number>, o: { programmeId?: string; plan?: Record<string, number>; year?: number } = {}) =>
  db.admissionRound.create({ data: { schoolId, intakeYear: o.year ?? 2026, kind, name: `ZZ ${kind} ${randomUUID().slice(0, 8)}`, programmeId: o.programmeId ?? null, opensAt: NOW, closesAt: NOW, seatsJson: JSON.stringify(seats), seatPlanJson: o.plan ? JSON.stringify(o.plan) : null }, select: { id: true } });
async function office(schoolId: string): Promise<ActiveContext> {
  const user = id();
  await db.user.create({ data: { id: user, name: "ZZ Gap seats office", email: `${user}@test.invalid`, prefs: "{}" } });
  users.push(user);
  const membership = (await db.membership.create({ data: { userId: user, schoolId, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  return { sessionId: "zz", membershipId: membership, schoolId, role: "ADMIN", user: { id: user, name: "ZZ Gap seats office", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperAdmin: false } } as unknown as ActiveContext;
}
const pct = (f: "ENROLMENT_PCT" | "RESERVED_SEATS_PCT", g: { facts: Parameters<typeof evaluate>[1] }) => evaluate(f, g.facts).value;
const cells = (csv: string) => csv.trim().split("\r\n").map((l) => l.split(","));
const sectionOf = (body: string, heading: string) => (JSON.parse(body) as FilingDocument).sections.find((s) => s.heading.startsWith(heading));

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterAll(async () => {
  vi.useRealTimers();
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 600_000);

describe("EXTRA-Q12: a cycle still running counts the years that have begun", () => {
  let c = "";
  beforeAll(async () => {
    c = await college("Running");
    const p = await programme(c, "ZZRUN", 300);
    for (const year of [2024, 2025, 2026]) await admit(c, p, 300, { year });
    await db.activity.createMany({ data: ["2024-09-01", "2025-09-01", "2026-09-01"].flatMap((at) => Array.from({ length: 10 }, (_, i) => ({ schoolId: c, kind: "SPORTS", title: `ZZ match ${i}`, at, participants: 20 }))) });
    await db.accreditationCycle.create({ data: { schoolId: c, framework: "AFFILIATED_UG", institutionType: "COLLEGE", windowFrom: "2024-06-01", windowTo: "2029-05-31" } });
  }, 120_000);

  it("300 seats a year from June 2024, all filled in the three years begun: 900 of 900, not of 1,500", async () => {
    const g = await gatherFacts(c, "2024-06-01", "2029-05-31", {});
    expect(pct("ENROLMENT_PCT", g)).toBe(100);
    expect(g.facts).toMatchObject({ admitted: 900, sanctionedSeats: 900, windowYears: 3 });
    // Thirty matches in three years are ten a year, not six.
    expect(evaluate("EVENTS_PER_YEAR", g.facts).value).toBe(10);
  });
  it("the self-study says how many years are counted; one over years that are past says nothing of it", async () => {
    const built = await buildFiling(c, "SSR", 2026, null);
    expect(built.body).toContain("3 of 5 years counted");
    expect(sectionOf(built.body, "Seats and admissions by year")?.table?.rows).toEqual([["2024-25", 300, 300, expect.anything(), expect.anything()], ["2025-26", 300, 300, expect.anything(), expect.anything()], ["2026-27", 300, 300, expect.anything(), expect.anything()], ["All years", 900, 900, expect.anything(), expect.anything()]]);
    expect((await buildFiling(c, "AQAR", 2025, null)).body).not.toContain("years counted");
  });
  it("a cycle whose first year is still ahead has no figure, and none is divided by nothing", async () => {
    const g = await gatherFacts(c, "2027-06-01", "2032-05-31", {});
    expect(g.facts).toMatchObject({ sanctionedSeats: null, windowYears: null });
    expect(evaluate("EVENTS_PER_YEAR", g.facts).value).toBeNull();
  });
});

describe("NAAC-06: the seats set aside and who filled them", () => {
  const WHOLE = { OPEN: 60, SC: 20, ST: 10, OBC: 20, VJNT: 10 };
  it("60 reserved seats typed in each of three rounds are 60, and 54 filled are 90 per cent, not 30", async () => {
    const c = await college("Rounds");
    const p = await programme(c, "ZZRND", 120);
    for (const kind of ["CAP_1", "CAP_2", "CAP_3"]) await round(c, kind, WHOLE);
    await admit(c, p, 18, { seatKind: "SC", feeGroup: "SC" });
    await admit(c, p, 10, { seatKind: "ST", feeGroup: "ST" });
    await admit(c, p, 16, { seatKind: "OBC", feeGroup: "OBC" });
    await admit(c, p, 10, { seatKind: "NT_C", feeGroup: "VJNT" });
    const g = await gatherFacts(c, "2026-06-01", "2027-05-31", {});
    expect(pct("RESERVED_SEATS_PCT", g)).toBe(90);
    expect(g.facts).toMatchObject({ reservedEarmarked: 60, reservedAdmitted: 54, admitted: 54 });
  });
  it("a cancelled admission, a lateral entrant, a principal's extra seat, a management seat and a reserved student on an open seat are not reserved seats filled", async () => {
    const c = await college("Left out");
    const p = await programme(c, "ZZOUT", 100);
    const cap = await round(c, "CAP_1", { OPEN: 40, SC: 10, MANAGEMENT: 10 }, { plan: { OPEN: 40, SC: 10, "SC/WOMEN": 3, TFWS: 2, MINORITY: 4, MANAGEMENT: 10 } });
    await admit(c, p, 8, { seatKind: "SC", feeGroup: "SC", category: "SC" });
    await admit(c, p, 2, { seatKind: "SC", feeGroup: "SC", status: "CANCELLED" });
    await admit(c, p, 3, { seatKind: "SC", feeGroup: "SC", yearOfStudy: 2 });
    await admit(c, p, 5, { seatKind: "OPEN", feeGroup: "SC", category: "SC" });
    await admit(c, p, 4, { seatKind: "MANAGEMENT", feeGroup: "MANAGEMENT", category: "SC" });
    const [extra] = await admit(c, p, 1, { seatKind: "SC", feeGroup: "SC" });
    await db.collegeApplication.create({ data: { schoolId: c, roundId: cap.id, programmeId: p.id, number: 1, applicantName: "ZZ Extra", category: "SC", quota: "CAP", status: "ADMITTED", admittedMembershipId: extra!, supernumeraryAt: NOW } as never });
    const g = await gatherFacts(c, "2026-06-01", "2027-05-31", {});
    expect(g.facts).toMatchObject({ reservedEarmarked: 10, reservedAdmitted: 8, admitted: 17 });
  });
  it("a student admitted straight to the second year is left out also after graduating, when the results close the seat", async () => {
    const c = await college("Lateral");
    const p = await programme(c, "ZZLAT", 60);
    await admit(c, p, 4, { seatKind: "SC", feeGroup: "SC", year: 2024, yearOfStudy: 3 });
    // Two entered the second year in 2024, finished in May 2026 and were closed with the results in July.
    const gone = await admit(c, p, 2, { seatKind: "SC", feeGroup: "SC", year: 2024, yearOfStudy: 3, status: "COMPLETED" });
    await db.membership.updateMany({ where: { schoolId: c, id: { in: gone } }, data: { leftAt: new Date("2026-07-10T06:00:00.000Z") } });
    const g = await gatherFacts(c, "2024-06-01", "2027-05-31", {});
    expect(g.facts).toMatchObject({ admitted: 4, reservedAdmitted: 4 });
    // One of this year's first year, put early into the second-year class of the year ahead, was still admitted to the first.
    const [early] = await admit(c, p, 1, { seatKind: "SC", feeGroup: "SC", year: 2026, yearOfStudy: 2 });
    const klass = await db.class.create({ data: { schoolId: c, name: "ZZ Lateral SY", gradeLevel: "2", joinCode: `ZGSE${TAIL}` }, select: { id: true } });
    const division = await db.division.create({ data: { schoolId: c, classId: klass.id, programmeId: p.id, yearOfStudy: 2, academicYear: "2027-28" }, select: { id: true } });
    await db.studentProgramme.update({ where: { studentMembershipId: early! }, data: { divisionId: division.id } });
    expect((await gatherFacts(c, "2024-06-01", "2027-05-31", {})).facts).toMatchObject({ admitted: 5, reservedAdmitted: 5 });
  });
  it("the rounds of one programme each are added, a whole-college round is not added to them, and filled never passes what was set aside", async () => {
    const c = await college("Mixed");
    const [a, b] = [await programme(c, "ZZMXA", 60), await programme(c, "ZZMXB", 60)];
    await round(c, "CAP_1", { OPEN: 40, SC: 12 }, { programmeId: a.id });
    await round(c, "CAP_2", { OPEN: 40, SC: 12 }, { programmeId: a.id });
    await round(c, "CAP_1", { OPEN: 40, SC: 8 }, { programmeId: b.id });
    expect((await gatherFacts(c, "2026-06-01", "2027-05-31", {})).facts.reservedEarmarked).toBe(20);
    await round(c, "MERIT", { OPEN: 80, SC: 20 });
    await admit(c, a, 23, { seatKind: "SC", feeGroup: "SC" });
    const g = await gatherFacts(c, "2026-06-01", "2027-05-31", {});
    expect(g.facts).toMatchObject({ reservedEarmarked: 20, reservedAdmitted: 20 });
  });
  it("where no round has a table, the total the coordinator typed is set against the reserved seats filled in the window", async () => {
    const c = await college("Typed");
    const p = await programme(c, "ZZTYP", 60);
    await admit(c, p, 9, { seatKind: "SC", feeGroup: "SC", year: 2025 });
    await admit(c, p, 9, { seatKind: "SC", feeGroup: "SC", year: 2026 });
    const g = await gatherFacts(c, "2025-06-01", "2027-05-31", { RESERVED_SEATS_EARMARKED: { value: 20 } });
    expect(g.facts).toMatchObject({ reservedEarmarked: 20, reservedAdmitted: 18 });
  });
});

describe("RANK-05: the seats approved for each year", () => {
  let c = "";
  let p = { id: "", scheme: "", departmentId: "" };
  let admin: ActiveContext;
  beforeAll(async () => {
    c = await college("Grown");
    p = await programme(c, "ZZGRW", 60);
    admin = await office(c);
    for (const [year, count] of [[2022, 60], [2023, 60], [2024, 60], [2025, 120], [2026, 120]] as const) await admit(c, p, count, { year });
  }, 120_000);

  it("60 seats for three years and 120 for two, all filled: 420 of 420, not of 600", async () => {
    // The office raises the number in August 2025, as the door has always let it.
    clock("2025-08-01T06:00:00.000Z");
    await academics.saveProgramme(admin, { id: p.id, departmentId: p.departmentId, code: "ZZGRW", name: "ZZ ZZGRW", level: "UG", durationYears: 3, intake: 120, regulator: "UGC", exitPoints: [] });
    clock(NOW);
    const g = await gatherFacts(c, "2022-06-01", "2027-05-31", {});
    expect(g.facts.sanctionedSeats).toBe(420);
    expect(pct("ENROLMENT_PCT", g)).toBe(100);
  });
  it("the ranking's strength is each running batch's own seats, and a past year's survey prints that year's", async () => {
    // 2024, 2025 and 2026: 60 + 120 + 120.
    expect((await nirfFacts(c, await gatherFacts(c, "2024-06-01", "2027-05-31", {}))).intake).toBe(300);
    const line = cells((await buildFiling(c, "AISHE", 2024, null)).body).find((r) => r[1]?.startsWith("ZZGRW ") || r[1]?.startsWith('"ZZGRW '));
    expect(line?.at(-1)).toMatch(/^60 \//);
    expect(cells((await buildFiling(c, "AFFILIATION_RETURN", 2025, null)).body).find((r) => r[0] === "ZZGRW")?.[2]).toBe("120");
  });
  it("the office types each year's seats with the letter; this year's is the one admission holds to", async () => {
    const letter = { letter: "AICTE/2026/77", letterOn: "2026-05-02" };
    const typed = [2021, 2022, 2023, 2024, 2025].map((year) => ({ year, seats: 60, letter: null, letterOn: null }));
    expect(await academics.saveProgrammeIntake(admin, { programmeId: p.id, years: [...typed, { year: 2026, seats: 90, ...letter }] })).toEqual({ intake: 90 });
    expect((await db.programme.findUniqueOrThrow({ where: { id: p.id }, select: { intake: true } })).intake).toBe(90);
    const shown = await academics.programmeSeats(admin);
    expect(shown.years).toEqual([2021, 2022, 2023, 2024, 2025, 2026]);
    expect(shown.of({ id: p.id, intake: 90 }, 2026)).toEqual({ seats: 90, ...letter, typed: true, from: "typed", approvalId: null, body: null, missing: ["UNIVERSITY"], given: [] });
    expect((await gatherFacts(c, "2022-06-01", "2027-05-31", {})).facts.sanctionedSeats).toBe(330);
  });
  it("a year still to come, a year twice, another college's programme and anybody but the office are refused, and nothing is written", async () => {
    const one = (year: number) => ({ year, seats: 10, letter: null, letterOn: null });
    const before = await db.filingWorksheet.count({ where: { schoolId: c } });
    await expect(academics.saveProgrammeIntake(admin, { programmeId: p.id, years: [one(2027)] })).rejects.toMatchObject({ key: "academics.refuseSeatsYear" });
    await expect(academics.saveProgrammeIntake(admin, { programmeId: p.id, years: [one(2026), one(2026)] })).rejects.toMatchObject({ key: "academics.refuseSeatsYear" });
    const other = await college("Other");
    const stranger = await office(other);
    await expect(academics.saveProgrammeIntake(stranger, { programmeId: p.id, years: [one(2026)] })).rejects.toMatchObject({ key: "access.entryNotFound" });
    await expect(academics.saveProgrammeIntake({ ...admin, role: "HOD" }, { programmeId: p.id, years: [one(2026)] })).rejects.toMatchObject({ key: "access.wrongRoleForThisAction" });
    expect(await db.filingWorksheet.count({ where: { schoolId: { in: [c, other] } } })).toBe(before);
  });
  it("the page shows every year's seats and its form saves them; a letter with no seats beside it is said, not dropped", async () => {
    who.ctx = admin;
    const { default: ProgrammesPage } = await import("@/app/(app)/admin/academics/programmes/page");
    const page = renderToStaticMarkup((await ProgrammesPage({ searchParams: Promise.resolve({}) })) as React.ReactElement);
    expect(page).toContain("Seats year by year");
    expect(page).toContain("2025-26: 60 · 2026-27: 90 (letter AICTE/2026/77)");
    for (const name of ["seats2021", "seats2026", "letter2026", "letterOn2026", "exit1"]) expect(page).toContain(`name="${name}"`);
    const { saveProgrammeIntakeAction } = await import("@/app/(app)/admin/academics/actions");
    const form = (of: Record<string, string>) => {
      const f = new FormData();
      f.set("programmeId", p.id);
      for (const y of ["2025", "2026"]) f.append("year", y);
      for (const [k, v] of Object.entries(of)) f.set(k, v);
      return f;
    };
    expect(await saveProgrammeIntakeAction(FORM_IDLE, form({ letter2025: "AICTE/2025/12" }))).toMatchObject({ ok: false, message: "The letter for 2025 has no number of seats beside it.", field: "seats2025", values: { letter2025: "AICTE/2025/12" } });
    expect(await saveProgrammeIntakeAction(FORM_IDLE, form({ seats2025: "120", letter2025: "AICTE/2025/12", letterOn2025: "2025-05-03", seats2026: "120" }))).toMatchObject({ ok: true });
    expect((await academics.programmeSeats(admin)).of({ id: p.id, intake: 0 }, 2025)).toEqual({ seats: 120, letter: "AICTE/2025/12", letterOn: "2025-05-03", typed: true, from: "typed", approvalId: null, body: null, missing: ["UNIVERSITY"], given: [] });
    expect((await gatherFacts(c, "2022-06-01", "2027-05-31", {})).facts.sanctionedSeats).toBe(420);
  });
  it("two programmes saved at once keep both, in the year's one row", async () => {
    const q = await programme(c, "ZZGRQ", 30);
    const one = (seats: number) => [{ year: 2026, seats, letter: null, letterOn: null }];
    await Promise.all([academics.saveProgrammeIntake(admin, { programmeId: p.id, years: one(91) }), academics.saveProgrammeIntake(admin, { programmeId: q.id, years: one(31) })]);
    const { of } = await academics.programmeSeats(admin);
    expect([of({ id: p.id, intake: 0 }, 2026).seats, of({ id: q.id, intake: 0 }, 2026).seats]).toEqual([91, 31]);
    await db.programme.delete({ where: { id: q.id } });
  });
  it("a four-year programme approved for 60, 60, 120 and 120 seats has a ranking strength of 360, not 480", async () => {
    const four = await college("Four years");
    const f = await programme(four, "ZZFOU", 120, 4);
    await academics.saveProgrammeIntake(await office(four), { programmeId: f.id, years: [[2023, 60], [2024, 60], [2025, 120], [2026, 120]].map(([year, seats]) => ({ year: year!, seats: seats!, letter: null, letterOn: null })) });
    expect((await nirfFacts(four, await gatherFacts(four, "2022-06-01", "2027-05-31", {}))).intake).toBe(360);
  });
  it("an older year typed alone, this year's left blank, leaves the number admission holds to as it was", async () => {
    const blank = await college("Blank");
    const b = await programme(blank, "ZZBLK", 120);
    const by = await office(blank);
    expect(await academics.saveProgrammeIntake(by, { programmeId: b.id, years: [{ year: 2021, seats: 60, letter: null, letterOn: null }] })).toEqual({ intake: 120 });
    const { of } = await academics.programmeSeats(by);
    expect([of({ id: b.id, intake: 0 }, 2021).seats, of({ id: b.id, intake: 0 }, 2026).seats]).toEqual([60, 120]);
  });
  it("a programme closed since then counts its seats in the years it ran", async () => {
    const closed = await college("Closed");
    const old = await programme(closed, "ZZOLD", 40);
    await programme(closed, "ZZNEW", 50);
    await admit(closed, old, 40, { year: 2024 });
    await db.programme.update({ where: { id: old.id }, data: { archivedAt: new Date("2025-07-10T00:00:00.000Z") } });
    expect((await gatherFacts(closed, "2024-06-01", "2027-05-31", {})).facts).toMatchObject({ sanctionedSeats: 40 + 50 * 3, admitted: 40 });
  });
});

describe("RANK-02: the category is the student's, the seat is the seat", () => {
  let c = "";
  let p = { id: "", scheme: "" };
  const managed: string[] = [];
  beforeAll(async () => {
    c = await college("Hundred");
    p = await programme(c, "ZZHUN", 100);
    await round(c, "CAP_1", { OPEN: 40, SC: 20, ST: 10, OBC: 15, VJNT: 5, MANAGEMENT: 10 });
    await admit(c, p, 40, { category: "GENERAL", gender: "M" });
    await admit(c, p, 20, { seatKind: "SC", feeGroup: "SC", category: "SC", gender: "F" });
    await admit(c, p, 10, { seatKind: "ST", feeGroup: "ST", category: "ST", gender: "T" });
    await admit(c, p, 15, { seatKind: "OBC", feeGroup: "OBC", category: "OBC", gender: "M" });
    await admit(c, p, 5, { seatKind: "NT_B", feeGroup: "VJNT", category: "NT_B" });
    managed.push(...(await admit(c, p, 4, { seatKind: "MANAGEMENT", feeGroup: "MANAGEMENT", category: "SC", gender: "F" })), ...(await admit(c, p, 6, { seatKind: "MANAGEMENT", feeGroup: "MANAGEMENT", category: null, gender: "M" })));
  }, 120_000);

  it("the accreditation figure is 50 seats filled under a reservation, not 60", async () => {
    const g = await gatherFacts(c, "2026-06-01", "2027-05-31", {});
    expect(g.facts).toMatchObject({ reservedAdmitted: 50, reservedEarmarked: 50 });
  });
  it("the survey's rows add up to 100, the four on management seats among the Scheduled Castes, with the six not on record named", async () => {
    const built = await buildFiling(c, "AISHE", 2026, null);
    const rows = cells(built.body).filter((r) => r[0] === "Students by category" && r[1] === "All programmes");
    const count: Record<string, string> = Object.fromEntries(rows.map((r) => [r.slice(2, -1).join(",").replace(/^"/, "").split(":")[0]!, r.at(-1)!]));
    expect(count).toEqual({
      General: "40 / 0 / 0 / 0 / 40",
      "Scheduled Caste (SC)": "0 / 24 / 0 / 0 / 24",
      "Scheduled Tribe (ST)": "0 / 0 / 10 / 0 / 10",
      "Other Backward Class (OBC)": "15 / 0 / 0 / 0 / 15",
      "Nomadic Tribe NT(B)": "0 / 0 / 0 / 5 / 5",
      "Category not on record": "6 / 0 / 0 / 0 / 6",
    });
    expect(rows.at(-1)![2]).toMatch(/^Category not on record/);
    expect(Object.values(count).reduce((a, x) => a + Number(x.split(" / ").at(-1)), 0)).toBe(built.figures.enrolled);
    expect(built.figures.categoryNotOnRecord).toBe(6);
    expect(built.body).toContain("MANAGEMENT 6");
    expect(built.body).toContain("ZZHUN · Year of study 1");
    expect(built.body).toMatch(/Other Backward in all[^\r]*15 \/ 0 \/ 0 \/ 5 \/ 20/);
  });
  it("the ranking's sheet, the return to the university and the self-study say the same, and each adds up", async () => {
    const nirf = cells((await buildFiling(c, "NIRF", 2026, null)).body).filter((r) => r[1] === "SS").slice(2);
    expect(nirf.map((r) => Number(r.at(-1)))).toEqual([40, 24, 10, 15, 5, 6]);
    const university = cells((await buildFiling(c, "AFFILIATION_RETURN", 2026, null)).body).filter((r) => r[0] === "Students by category");
    expect(university.map((r) => Number(r[4]))).toEqual([40, 24, 10, 15, 5, 6]);
    const ssr = sectionOf((await buildFiling(c, "AQAR", 2026, null)).body, "Students by category")!.table!.rows;
    expect(ssr.map((r) => r.at(-1))).toEqual([40, 24, 10, 15, 5, 6]);
    expect([nirf.at(-1)![2], university.at(-1)![1], ssr.at(-1)![0]]).toEqual(Array(3).fill("Category not on record"));
  });
  it("while a seat has no kind on record the share is not given, and the reason and the paper say how many", async () => {
    await db.programmeEnrolment.updateMany({ where: { schoolId: c, studentMembershipId: { in: managed } }, data: { seatKind: null } });
    const g = await gatherFacts(c, "2026-06-01", "2027-05-31", {});
    expect(g.facts.reservedAdmitted).toBeNull();
    expect(g.reasons.reservedAdmitted).toBe("seats:10/100");
    expect(pct("RESERVED_SEATS_PCT", g)).toBeNull();
    expect((await buildFiling(c, "AQAR", 2026, null)).body).toContain("Not recorded: 10 of 100 seats have no kind");
  });
  it("before the office fills the categories in, the survey says 20, 10 and 70 not on record, and still adds up to 100", async () => {
    // What the old list of groups could tell: the twenty and the ten, and nothing of the rest.
    await db.pupilRecord.updateMany({ where: { schoolId: c, NOT: { category: { in: ["SC", "ST"] } } }, data: { category: null } });
    await db.pupilRecord.updateMany({ where: { schoolId: c, studentMembershipId: { in: managed } }, data: { category: null } });
    const rows = cells((await buildFiling(c, "AISHE", 2026, null)).body).filter((r) => r[0] === "Students by category" && r[1] === "All programmes");
    expect(rows.map((r) => [r[2]!.replace(/^"/, "").split(":")[0], Number(r.at(-1)!.split(" / ").at(-1))])).toEqual([["Scheduled Caste (SC)", 20], ["Scheduled Tribe (ST)", 10], ["Category not on record", 70]]);
  });
});
