/**
 * The office's Approvals page (24 December 2026): every letter, certificate and application of a college with its
 * sessions, its seats and its paper; what runs out; what the session still lacks; the seats each letter gives.
 *
 * Scratch ZZ colleges and one ZZ school of this suite's own, removed afterwards by the ids collected here. The clock
 * stands at 23 December 2026, so that the days left and the session do not move with the day the suite runs.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import * as c from "@edulink/contracts";
import { APPROVALS as DOORS } from "@/lib/api-catalog/approvals";
import { approvedSeats } from "@/lib/approval-seats";
import * as lib from "@/lib/approvals";
import { ToastProvider } from "@/components/ui/toast";
import { DICTIONARIES, translator } from "@/lib/i18n/dictionary";
import { gateRequest } from "@/lib/role-gate";
import { FORM_IDLE } from "@/lib/form-state";
import type { ActiveContext } from "@/lib/session";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), notFound: () => { throw new Error("NOT FOUND PAGE"); }, usePathname: () => "/", useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), getSession: async () => who.ctx }));

vi.stubGlobal("React", React);
const db = new PrismaClient();
const STAMP = Date.now();
const NOW = new Date("2026-12-23T06:00:00.000Z");
const schools: string[] = [];
const users: string[] = [];
const id = () => `zzglt${randomUUID().replaceAll("-", "")}`;
let n = 0;

async function college(name: string, more: Record<string, unknown> = {}): Promise<string> {
  n += 1;
  const s = await db.school.create({ data: { name: `ZZ Gap letters ${name} ${STAMP}`, slug: `zz-gap-letters-${n}-${STAMP}`, code: `ZGLT${n}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-letters-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, ...more }, select: { id: true } });
  schools.push(s.id);
  return s.id;
}
async function person(schoolId: string, role: string): Promise<ActiveContext> {
  const user = id();
  await db.user.create({ data: { id: user, name: `ZZ Gap letters ${role}`, email: `${user}@test.invalid`, prefs: "{}" } });
  users.push(user);
  const m = await db.membership.create({ data: { userId: user, schoolId, role, status: "ACTIVE" }, select: { id: true } });
  return { sessionId: "zz", membershipId: m.id, schoolId, role, user: { id: user, name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperAdmin: false } } as unknown as ActiveContext;
}
async function programme(schoolId: string, code: string, regulator: string, intake: number, more: Record<string, unknown> = {}) {
  const departmentId = (await db.department.create({ data: { schoolId, code: `D${code}`, name: `ZZ Department ${code}` }, select: { id: true } })).id;
  const p = await db.programme.create({ data: { schoolId, departmentId, code, name: `ZZ ${code} course`, level: "UG", durationYears: 4, intake, regulator, ...more }, select: { id: true } });
  const scheme = await db.scheme.create({ data: { schoolId, programmeId: p.id, name: `ZZ scheme ${code}`, effectiveYear: 2020 }, select: { id: true } });
  return { id: p.id, scheme: scheme.id, code };
}
async function admit(schoolId: string, p: { id: string; scheme: string }, count: number, year = 2026) {
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id() }));
  await db.user.createMany({ data: rows.map((r, i) => ({ id: r.user, name: `ZZ Gap letters student ${i + 1}`, email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId, role: "STUDENT", status: "ACTIVE" })) });
  await db.studentProgramme.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, programmeId: p.id, schemeId: p.scheme, entryYear: year, yearOfStudy: 1 })) });
  await db.programmeEnrolment.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, programmeId: p.id, yearOfEntry: year, category: "OPEN", quota: "CAP", status: "ACTIVE", seatKind: "OPEN" })) });
}
const letter = (more: Record<string, unknown>) => c.approvalSaveSchema.parse({ kind: "COUNCIL_YEARLY", body: "AICTE", fromSession: 2026, toSession: 2026, ...more });
const save = (ctx: ActiveContext, more: Record<string, unknown>) => lib.saveApproval(ctx, letter(more));
const rowsOf = (schoolId: string) => db.collegeApproval.count({ where: { schoolId } });
const ticket = async (ctx: ActiveContext) => {
  const fileId = `${randomUUID()}.pdf`;
  await db.uploadTicket.create({ data: { userId: ctx.user.id, fileId, mime: "application/pdf", size: 10 } });
  return fileId;
};
const rule = (key: string) => expect.objectContaining({ key });
const cells = (csv: string) => csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/).map((l) => l.split(","));
const get = (path: string) => new Request(`http://localhost/api/v1/approvals${path}`);
const post = (path: string, body: unknown) => new Request(`http://localhost/api/v1/approvals${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = (approvalId: string) => ({ params: Promise.resolve({ approvalId }) });
const draw = (node: React.ReactNode) => renderToStaticMarkup(React.createElement(ToastProvider, null, node));
const render = async (query: Record<string, string> = {}) => {
  const { default: Page } = await import("@/app/(app)/admin/approvals/page");
  return draw(await Page({ searchParams: Promise.resolve(query) }));
};

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterAll(async () => {
  vi.useRealTimers();
  if (users.length) {
    await db.uploadTicket.deleteMany({ where: { userId: { in: users } } });
    await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  }
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 600_000);

describe("the seats of each session, by the letters on file", () => {
  let school = "";
  let office: ActiveContext;
  let cse: Awaited<ReturnType<typeof programme>>;
  let civil: Awaited<ReturnType<typeof programme>>;
  beforeAll(async () => {
    school = await college("Seats", { region: "Maharashtra", aicteApprovalRef: "Western/1-23/2025/EOA", ugcApprovalRef: "F.8-1/2019" });
    office = await person(school, "ADMIN");
    cse = await programme(school, "ZZCSE", "AICTE", 150);
    civil = await programme(school, "ZZCIV", "AICTE", 60);
  }, 60_000);
  const course = async (session: number, code = "ZZCSE") => (await lib.approvals(office, { session })).courses.find((x) => x.code === code)!;

  it("with no letter the number typed stands, the letters not on file are named, and the typed references are called no letter", async () => {
    expect(await course(2026)).toMatchObject({ council: null, state: null, university: null, seats: 150, seatsFrom: "typed", missing: ["AICTE", "UNIVERSITY"], over: false });
    who.ctx = office;
    const page = await render();
    expect(page).toContain("typed reference, no letter: Western/1-23/2025/EOA");
    expect(page).toContain("typed reference, no letter: F.8-1/2019");
    expect(page).toContain("No letter on file yet");
  });

  it("2026-27 to 2028-29 with 120 and a later letter for 2027-28 with 90: 120, 90, 120, and none for 2029-30", async () => {
    await save(office, { toSession: 2028, letterNumber: "EOA/2026/1", letterDate: "2026-04-10", appliedOn: "2026-01-12", seats: [{ programmeId: cse.id, seats: 120 }] });
    await save(office, { fromSession: 2027, toSession: 2027, purpose: "FEWER_SEATS", letterNumber: "EOA/2026/9", letterDate: "2026-11-02", seats: [{ programmeId: cse.id, seats: 90 }] });
    const council = [];
    for (const session of [2026, 2027, 2028, 2029]) council.push((await course(session)).council);
    expect(council).toEqual([120, 90, 120, null]);
    expect(await course(2027)).toMatchObject({ seats: 90, seatsFrom: "letter" });
    expect(await course(2029)).toMatchObject({ seats: 150, seatsFrom: "typed", missing: ["AICTE", "UNIVERSITY"] });
  });

  it("a course the letter does not name is not 0; a course typed 0 is closed", async () => {
    expect(await course(2026, "ZZCIV")).toMatchObject({ council: null, seats: 60, seatsFrom: "typed", missing: ["AICTE", "UNIVERSITY"] });
    await save(office, { fromSession: 2028, toSession: 2028, purpose: "CLOSURE", letterNumber: "EOA/2026/11", letterDate: "2026-12-01", seats: [{ programmeId: civil.id, seats: 0 }] });
    expect(await course(2028, "ZZCIV")).toMatchObject({ council: 0, seats: 0, seatsFrom: "letter", missing: ["UNIVERSITY"] });
  });

  it("the lowest of the council, the State and the university governs, and the State's is never called missing", async () => {
    await save(office, { kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", letterNumber: "AFF/77", letterDate: "2026-06-01", seats: [{ programmeId: cse.id, seats: 100 }] });
    expect(await course(2026)).toMatchObject({ council: 120, state: null, university: 100, seats: 100, missing: [] });
  });

  it("the table is the rule admission reads: a letter that ended before the session gives it nothing, and another council's number counts", async () => {
    const same = async (session: number) => {
      const [row, r] = [await course(session, "ZZCIV"), (await approvedSeats(school))({ id: civil.id, intake: 60 }, session)];
      expect(row).toMatchObject({ seats: r.seats, seatsFrom: r.from, missing: r.missing });
    };
    const old = await save(office, { kind: "AFFILIATION_PERMANENT", body: "UNIVERSITY", fromSession: 2024, toSession: null, validUntil: "2026-06-30", letterNumber: "AFF/1", letterDate: "2024-06-01", seats: [{ programmeId: civil.id, seats: 30 }] });
    expect(await course(2025, "ZZCIV")).toMatchObject({ university: 30, seats: 30 });
    expect(await course(2026, "ZZCIV")).toMatchObject({ university: null, seats: 60, seatsFrom: "typed", missing: ["AICTE", "UNIVERSITY"] });
    for (const session of [2025, 2026]) await same(session);
    const second = await save(office, { kind: "COUNCIL_FIRST", body: "COA", fromSession: 2026, toSession: 2026, letterNumber: "COA/5", letterDate: "2026-05-01", seats: [{ programmeId: civil.id, seats: 20 }] });
    expect(await course(2026, "ZZCIV")).toMatchObject({ council: 20, seats: 20, seatsFrom: "letter", missing: ["AICTE", "UNIVERSITY"] });
    await same(2026);
    for (const l of [old, second]) await lib.withdrawApproval(office, l.id, "ZZ case over");
  });

  it("two admitted over one seat turn the row red, and nobody is removed", async () => {
    const mech = await programme(school, "ZZMEC", "AICTE", 60);
    await save(office, { letterNumber: "EOA/2026/20", letterDate: "2026-07-01", purpose: "NEW_COURSE", seats: [{ programmeId: mech.id, seats: 1 }] });
    await admit(school, mech, 3);
    expect(await course(2026, "ZZMEC")).toMatchObject({ admitted: 3, seats: 1, over: true });
    who.ctx = office;
    const page = await render();
    expect(page).toMatch(/data-over="true"[^>]*bg-danger-soft/);
    expect(page.match(/data-over/g)).toHaveLength(1);
    expect(page).toContain("2 more admitted than the letters allow");
    expect(await db.programmeEnrolment.count({ where: { schoolId: school, programmeId: mech.id, status: "ACTIVE" } })).toBe(3);
  });

  it("the second spreadsheet gives the seats by programme and session with the letters' numbers", async () => {
    const [headers, ...rows] = cells((await lib.approvalsSheet(office, { sheet: "seats" })).csv);
    expect(headers!.slice(0, 5)).toEqual(["Session", "Code", "Programme", "Council", "Council's letter number"]);
    expect(rows.find((r) => r[0] === "2027-28" && r[1] === "ZZCSE")!.slice(3, 5)).toEqual(["90", "EOA/2026/9"]);
    expect(rows.find((r) => r[0] === "2026-27" && r[1] === "ZZCSE")).toEqual(["2026-27", "ZZCSE", "ZZ ZZCSE course", "120", "EOA/2026/1", "", "", "100", "AFF/77", "100", "by letter", "", "0"]);
  });

  it("two letters of one body and one day with different seats for one session are refused", async () => {
    await expect(save(office, { letterNumber: "EOA/2026/1-B", letterDate: "2026-04-10", seats: [{ programmeId: cse.id, seats: 180 }] })).rejects.toEqual(rule("approvals.refuseTwoNumbers"));
  });

  it("AICTE wants the college's data each year, also under a letter for several", async () => {
    const aicte = async (session: number) => (await lib.approvals(office, { session })).expected.find((e) => e.body === "AICTE")!;
    expect(await aicte(2026)).toMatchObject({ standing: "IN_FORCE", yearlyDataOpen: false, usualDays: ["2026-04-30"] });
    await save(office, { fromSession: 2029, toSession: 2031, letterNumber: "EOA/2026/30", letterDate: "2026-12-02", seats: [{ programmeId: cse.id, seats: 120 }] });
    expect(await aicte(2030)).toMatchObject({ standing: "IN_FORCE", yearlyDataOpen: true });
    expect(await aicte(2035)).toMatchObject({ standing: "NOT_ON_FILE", yearlyDataOpen: false });
  });
});

describe("what runs out, and what the session still needs", () => {
  it("a fire certificate to 31 March 2027 has 98 days left; NAAC's grade is among them from the profile", async () => {
    const school = await college("Running", { naacGrade: "A+", naacValidUntil: new Date("2027-02-10T00:00:00Z") });
    const office = await person(school, "ADMIN");
    const fire = { kind: "FIRE_SAFETY", body: "FIRE_SERVICE", fromSession: null, toSession: null };
    await save(office, { ...fire, title: "Main building", letterDate: "2025-04-01", validUntil: "2026-03-31" });
    await save(office, { ...fire, title: "Main building", letterDate: "2026-04-01", validUntil: "2027-03-31" });
    await save(office, { ...fire, title: "Hostel", letterDate: "2025-04-01", validUntil: "2026-12-22" });
    const { running } = await lib.approvals(office);
    // The renewed certificate has taken the first one's place; the hostel's own has not been renewed.
    expect(running.map((r) => [r.kind, r.title, r.standing, r.daysLeft])).toEqual([["FIRE_SAFETY", "Hostel", "ENDED", -1], ["NAAC_GRADE", "A+", "IN_FORCE", 49], ["FIRE_SAFETY", "Main building", "IN_FORCE", 98]]);
    who.ctx = office;
    const page = await render();
    expect(page).toContain("98 days left");
    expect(page).toContain("NAAC grade A+");
    expect(page).toContain("1 day ago");
  });

  it("a council's newer letter takes the older one's place whatever their titles, and the one that runs longest stands", async () => {
    const school = await college("Titles", {});
    const office = await person(school, "ADMIN");
    await programme(school, "ZZTIT", "AICTE", 60);
    await save(office, { title: "EOA 2025-26", fromSession: 2025, toSession: 2025, letterNumber: "EOA/1", letterDate: "2025-05-10", validUntil: "2026-05-31" });
    await save(office, { title: "EOA 2026-27", letterNumber: "EOA/2", letterDate: "2026-05-12", validUntil: "2027-05-31" });
    const lease = { kind: "LEASE", body: "OTHER", fromSession: null, toSession: null, title: "Main campus" };
    await save(office, { ...lease, letterDate: "2020-01-01", validUntil: "2045-06-30" });
    await save(office, { ...lease, letterDate: "2024-01-01", validUntil: "2030-06-30" });
    expect((await lib.approvals(office)).running.map((r) => [r.kind, r.title, r.endsOn])).toEqual([["COUNCIL_YEARLY", "EOA 2026-27", "2027-05-31"], ["LEASE", "Main campus", "2045-06-30"]]);
  });

  it("the session has a line for each building's certificate, so that one in force does not speak for the other", async () => {
    const school = await college("Buildings", {});
    const office = await person(school, "ADMIN");
    const fire = { kind: "FIRE_SAFETY", body: "FIRE_SERVICE", fromSession: null, toSession: null };
    const lines = async (session = 2026) => (await lib.approvals(office, { session })).expected.filter((e) => e.kind === "FIRE_SAFETY").map((e) => [e.title, e.standing]);
    expect(await lines()).toEqual([["", "NOT_ON_FILE"]]);
    await save(office, { ...fire, title: "Main building", letterDate: "2026-04-01", validUntil: "2027-03-31" });
    expect(await lines()).toEqual([["Main building", "IN_FORCE"]]);
    // The hostel's ended in this session, the old library's in the one before.
    await save(office, { ...fire, title: "Hostel", letterDate: "2025-10-01", validUntil: "2026-09-30" });
    await save(office, { ...fire, title: "Old library", letterDate: "2025-04-01", validUntil: "2026-03-31" });
    expect((await lines()).sort()).toEqual([["Hostel", "ENDED"], ["Main building", "IN_FORCE"]]);
    who.ctx = office;
    expect(await render()).toMatch(/Fire safety certificate · Hostel/);
    await save(office, { ...fire, title: " hostel ", letterDate: "2026-10-05", validUntil: "2027-10-04" });
    expect((await lines()).map(([, standing]) => standing)).toEqual(["IN_FORCE", "IN_FORCE"]);
  });

  it("an award for one programme does not hide the end of another's", async () => {
    const school = await college("Awards");
    const office = await person(school, "IQAC");
    const [a, b] = [await programme(school, "ZZA", "AICTE", 60), await programme(school, "ZZB", "AICTE", 60)];
    const nba = { kind: "NBA_AWARD", body: "NBA", fromSession: null, toSession: null };
    await save(office, { ...nba, letterDate: "2024-07-01", validUntil: "2027-06-30", seats: [{ programmeId: a.id, seats: null }] });
    await save(office, { ...nba, letterDate: "2026-07-01", validUntil: "2029-06-30", seats: [{ programmeId: b.id, seats: null }] });
    expect((await lib.approvals(office)).running.map((r) => r.endsOn)).toEqual(["2027-06-30", "2029-06-30"]);
    await save(office, { ...nba, letterDate: "2026-11-01", validUntil: "2030-06-30", seats: [{ programmeId: a.id, seats: null }] });
    expect((await lib.approvals(office)).running.map((r) => r.endsOn)).toEqual(["2029-06-30", "2030-06-30"]);
    // An award names a programme and gives it no number of seats.
    expect((await lib.approvals(office)).courses.map((x) => x.seatsFrom)).toEqual(["typed", "typed"]);
    await expect(save(office, { ...nba, seats: [{ programmeId: a.id, seats: 60 }] })).rejects.toEqual(rule("approvals.refuseSeatsHere"));
  });

  it("AICTE's yearly letter is looked for only where a programme is under AICTE, and an autonomous college is asked for its affiliation too", async () => {
    const school = await college("Arts", { kind: "AUTONOMOUS_COLLEGE", region: "Karnataka" });
    const office = await person(school, "ADMIN");
    await programme(school, "ZZBA", "UGC", 60);
    const lines = async () => (await lib.approvals(office)).expected.map((e) => [e.kind, e.body, e.standing]);
    expect(await lines()).toEqual([["AFFILIATION_YEARLY", "UNIVERSITY", "NOT_ON_FILE"], ["FIRE_SAFETY", null, "NOT_ON_FILE"], ["OCCUPANCY", null, "NOT_ON_FILE"]]);
    expect((await lib.approvals(office)).courses[0]!.missing).toEqual(["UNIVERSITY"]);
    await programme(school, "ZZBCA", "AICTE", 60);
    expect((await lines())[0]).toEqual(["COUNCIL_YEARLY", "AICTE", "NOT_ON_FILE"]);
    await save(office, { state: "APPLIED", appliedOn: "2026-02-02" });
    expect((await lines())[0]).toEqual(["COUNCIL_YEARLY", "AICTE", "APPLIED"]);
    // A permanent affiliation in force stands where no yearly letter is on file.
    await save(office, { kind: "AFFILIATION_PERMANENT", body: "UNIVERSITY", fromSession: 2020, toSession: null, letterDate: "2020-06-01" });
    expect((await lines())[1]).toEqual(["AFFILIATION_PERMANENT", "UNIVERSITY", "IN_FORCE"]);
  });
  it("the half-yearly fire certificate is Maharashtra's, with its two usual days", async () => {
    const office = await person(await college("Fire", { region: "Maharashtra" }), "ADMIN");
    expect((await lib.approvals(office)).expected.find((e) => e.kind === "FIRE_MAINTENANCE")).toMatchObject({ usualDays: ["2026-07-31", "2027-01-31"] });
  });
});

describe("a letter entered, put right and withdrawn", () => {
  let school = "";
  let office: ActiveContext;
  let p: Awaited<ReturnType<typeof programme>>;
  beforeAll(async () => {
    school = await college("Writing");
    office = await person(school, "ADMIN");
    p = await programme(school, "ZZIT", "AICTE", 60);
  });

  it("saved twice, one after the other and both at once, it is one row and one line of the audit log", async () => {
    const x = { letterNumber: "EOA/TWICE", letterDate: "2026-04-10", seats: [{ programmeId: p.id, seats: 60 }] };
    const both = await Promise.all([save(office, x), save(office, x)]);
    const third = await save(office, x);
    expect(new Set([...both, third].map((l) => l.id)).size).toBe(1);
    expect(await rowsOf(school)).toBe(1);
    expect(await db.auditLog.count({ where: { schoolId: school, action: "approvals.add" } })).toBe(1);
  });

  it("put right, its number, its seats and its paper change; a paper left out stays", async () => {
    const [first] = (await lib.approvals(office)).letters;
    const change = { id: first!.id, letterNumber: "EOA/RIGHT", letterDate: "2026-04-10", seats: [{ programmeId: p.id, seats: 40 }] };
    const paper = await ticket(office);
    expect(await save(office, { ...change, fileId: paper })).toMatchObject({ id: first!.id, letterNumber: "EOA/RIGHT", fileId: paper, seats: [{ code: "ZZIT", seats: 40 }] });
    expect((await save(office, change)).fileId).toBe(paper);
    expect(await db.auditLog.count({ where: { schoolId: school, action: "approvals.change" } })).toBe(1);
    expect(await db.iqacFile.findFirst({ where: { fileId: paper }, select: { purpose: true, schoolId: true } })).toEqual({ purpose: c.APPROVAL_FILE_PURPOSE, schoolId: school });
  });

  it("takes only a paper the writer has just uploaded", async () => {
    const other = await person(school, "IQAC");
    const theirs = await ticket(other);
    const before = await rowsOf(school);
    await expect(save(office, { letterNumber: "EOA/FILE", fileId: theirs })).rejects.toEqual(rule("iqac.refuseFile"));
    expect(await rowsOf(school)).toBe(before);
    expect((await db.uploadTicket.findFirstOrThrow({ where: { fileId: theirs } })).consumedAt).toBeNull();
  });

  it("refuses what a letter cannot be: another body's, a yearly one without sessions, a day still to come, seats on a certificate, a blank number", async () => {
    await expect(save(office, { kind: "AFFILIATION_YEARLY", body: "AICTE" })).rejects.toEqual(rule("approvals.refuseBody"));
    await expect(save(office, { fromSession: null, toSession: null })).rejects.toEqual(rule("approvals.refuseNoSession"));
    await expect(save(office, { toSession: null })).rejects.toEqual(rule("approvals.refuseNoSession"));
    await expect(save(office, { letterDate: "2026-12-24" })).rejects.toEqual(rule("approvals.refuseAhead"));
    await expect(save(office, { kind: "FIRE_SAFETY", body: "FIRE_SERVICE", seats: [{ programmeId: p.id, seats: 4 }] })).rejects.toEqual(rule("approvals.refuseSeatsHere"));
    await expect(save(office, { seats: [{ programmeId: p.id, seats: null }] })).rejects.toEqual(rule("approvals.refuseSeatsBlank"));
    // Its number would be read back into every year before the letter was written.
    await expect(save(office, { kind: "STATE_PERMISSION", body: "STATE", fromSession: null, toSession: null, seats: [{ programmeId: p.id, seats: 60 }] })).rejects.toEqual(rule("approvals.refuseSeatsNoSession"));
  });

  it("withdrawn as a wrong entry it takes its open points with it, and leaves the closed ones and another letter's as they were", async () => {
    const [mine, other] = [await save(office, { letterNumber: "EOA/ZZ/POINTS" }), await save(office, { letterNumber: "EOA/ZZ/OTHER" })];
    const point = (approvalId: string, text: string, more: Record<string, unknown> = {}) => db.collegeApprovalPoint.create({ data: { schoolId: school, approvalId, kind: "QUESTION", text, receivedOn: "2026-12-01", dueOn: "2026-12-30", createdByUserId: office.user.id, ...more }, select: { id: true } });
    const [open, closed, theirs] = [await point(mine.id, "ZZ open"), await point(mine.id, "ZZ closed", { result: "ACCEPTED", closedOn: "2026-12-10" }), await point(other.id, "ZZ another letter's")];
    await lib.withdrawApproval(office, mine.id, "Typed twice");
    const now = async (x: { id: string }) => db.collegeApprovalPoint.findUniqueOrThrow({ where: { id: x.id }, select: { result: true, closedOn: true } });
    expect([await now(open), await now(closed), await now(theirs)]).toEqual([{ result: "DROPPED", closedOn: "2026-12-23" }, { result: "ACCEPTED", closedOn: "2026-12-10" }, { result: null, closedOn: null }]);
    expect((await db.auditLog.findFirstOrThrow({ where: { schoolId: school, action: "approvals.withdraw", targetId: mine.id } })).meta).toContain('"pointsClosed":1');
    await db.collegeApprovalPoint.deleteMany({ where: { schoolId: school, approvalId: { in: [mine.id, other.id] } } });
    await db.collegeApproval.deleteMany({ where: { schoolId: school, id: { in: [mine.id, other.id] } } });
    await db.auditLog.deleteMany({ where: { schoolId: school, targetId: { in: [mine.id, other.id] } } });
  });

  it("withdrawn with a reason it stays in the list, counts for nothing, keeps its first reason and cannot be changed", async () => {
    const [l] = (await lib.approvals(office)).letters;
    expect((await lib.approvals(office)).courses[0]).toMatchObject({ seats: 40, seatsFrom: "letter" });
    await lib.withdrawApproval(office, l!.id, "Typed from last year's letter");
    expect(await lib.withdrawApproval(office, l!.id, "Another reason")).toMatchObject({ state: "WITHDRAWN", withdrawnReason: "Typed from last year's letter" });
    const after = await lib.approvals(office);
    expect(after.letters.map((x) => x.id)).toContain(l!.id);
    expect(after.courses[0]).toMatchObject({ seats: 60, seatsFrom: "typed" });
    await expect(save(office, { id: l!.id, letterNumber: "EOA/AGAIN" })).rejects.toEqual(rule("approvals.refuseWithdrawn"));
    expect(await db.auditLog.count({ where: { schoolId: school, action: "approvals.withdraw" } })).toBe(1);
    // The same letter entered again is a new row: the withdrawn one is not brought back.
    const again = await save(office, { letterNumber: "EOA/RIGHT", letterDate: "2026-04-10", seats: [{ programmeId: p.id, seats: 40 }] });
    expect(again.id).not.toBe(l!.id);
  });

  it("the web form: a ticked programme left without a number is refused beside its box, and a full one is saved", async () => {
    const { saveLetterAction, withdrawLetterAction } = await import("@/app/(app)/admin/approvals/actions");
    who.ctx = office;
    const form = (more: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ kind: "COUNCIL_YEARLY", body: "AICTE", purpose: "MORE_SEATS", state: "GRANTED", fromSession: "2027", toSession: "2027", letterNumber: "EOA/FORM", [`course_${p.id}`]: "on", ...more })) f.set(k, v);
      return f;
    };
    const before = await rowsOf(school);
    const refused = await saveLetterAction(FORM_IDLE, form({ [`seats_${p.id}`]: "" }));
    expect(refused).toMatchObject({ ok: false, field: `seats_${p.id}` });
    expect(await rowsOf(school)).toBe(before);
    expect(await saveLetterAction(FORM_IDLE, form({ [`seats_${p.id}`]: "90" }))).toMatchObject({ ok: true });
    const row = await db.collegeApproval.findFirstOrThrow({ where: { schoolId: school, letterNumber: "EOA/FORM" }, select: { id: true, seats: { select: { seats: true } } } });
    expect(row.seats).toEqual([{ seats: 90 }]);
    const w = new FormData();
    w.set("approvalId", row.id);
    w.set("reason", "Entered by mistake");
    expect(await withdrawLetterAction(FORM_IDLE, w)).toMatchObject({ ok: true });
    expect(await db.collegeApproval.findUniqueOrThrow({ where: { id: row.id }, select: { state: true } })).toEqual({ state: "WITHDRAWN" });
  });

  it("the web form's paper is kept with the letter; the form sent twice keeps the first copy and leaves no second", async () => {
    const { saveLetterAction } = await import("@/app/(app)/admin/approvals/actions");
    const { deleteStoredFile, readStoredFile } = await import("@/lib/storage");
    who.ctx = office;
    const form = () => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ kind: "LEASE", body: "OTHER", purpose: "OTHER", state: "GRANTED", title: "Workshop land", validUntil: "2030-05-31" })) f.set(k, v);
      f.set("file", new File([Buffer.from("%PDF-1.4\n%%EOF\n")], "zz-lease.pdf", { type: "application/pdf" }));
      return f;
    };
    expect(await saveLetterAction(FORM_IDLE, form())).toMatchObject({ ok: true });
    const first = await db.collegeApproval.findFirstOrThrow({ where: { schoolId: school, kind: "LEASE" }, select: { fileId: true } });
    try {
      expect(await saveLetterAction(FORM_IDLE, form())).toMatchObject({ ok: true });
      expect(await db.collegeApproval.findMany({ where: { schoolId: school, kind: "LEASE" }, select: { fileId: true } })).toEqual([first]);
      expect(await readStoredFile(first.fileId!)).not.toBeNull();
      expect(await db.uploadTicket.count({ where: { userId: office.user.id, consumedAt: null } })).toBe(0);
    } finally {
      await deleteStoredFile(first.fileId!);
    }
  });

  it("a change begun while the entry is being withdrawn does not grant it again", async () => {
    const l = await save(office, { letterNumber: "EOA/RACE" });
    let withdrawn!: Promise<unknown>;
    let changed!: Promise<unknown>;
    // The row is held, so that both are under way at once: the withdrawal first, then the change.
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "CollegeApproval" WHERE id = ${l.id} FOR UPDATE`;
      withdrawn = lib.withdrawApproval(office, l.id, "Entered by mistake");
      await new Promise((r) => setTimeout(r, 500));
      changed = save(office, { id: l.id, letterNumber: "EOA/RACE-2" }).catch((error: unknown) => error);
      await new Promise((r) => setTimeout(r, 500));
    });
    await withdrawn;
    expect(await changed).toEqual(rule("approvals.refuseWithdrawn"));
    expect(await db.collegeApproval.findUniqueOrThrow({ where: { id: l.id }, select: { state: true, letterNumber: true } })).toEqual({ state: "WITHDRAWN", letterNumber: "EOA/RACE" });
  });
});

describe("the list: searched, cut at 200 and downloaded", () => {
  let school = "";
  let office: ActiveContext;
  beforeAll(async () => {
    school = await college("List");
    office = await person(school, "ADMIN");
    await db.collegeApproval.createMany({ data: Array.from({ length: 205 }, (_, i) => ({ schoolId: school, kind: "OTHER", body: "OTHER", title: `ZZ paper ${String(i).padStart(3, "0")}`, letterDate: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10), createdByUserId: office.user.id })) });
    await save(office, { kind: "FIRE_SAFETY", body: "LOCAL_AUTHORITY", fromSession: null, toSession: null, letterNumber: "NMC/FIRE/7", letterDate: "2026-05-05" });
  });
  it("shows the newest 200 and says how many there are; a search finds the oldest", async () => {
    const all = await lib.approvals(office);
    expect([all.letters.length, all.lettersFound]).toEqual([200, 206]);
    expect(all.letters.map((l) => l.title)).not.toContain("ZZ paper 000");
    expect((await lib.approvals(office, { q: "paper 000" })).letters.map((l) => l.title)).toEqual(["ZZ paper 000"]);
    expect((await lib.approvals(office, { q: "nmc/fire" })).letters).toHaveLength(1);
    expect((await lib.approvals(office, { body: "LOCAL_AUTHORITY" })).letters).toHaveLength(1);
    who.ctx = office;
    expect(await render()).toContain("The newest 200 of 206 are shown");
    expect(await render({ q: "nothing like it" })).toContain("Nothing matches");
    // An address typed by hand with a kind nobody has opens the page all the same.
    expect(await render({ kind: "NO_SUCH" })).toContain("NMC/FIRE/7");
  });
  it("the spreadsheet holds every one that was found, and is written down in the audit log", async () => {
    const [headers, ...rows] = cells((await lib.approvalsSheet(office, { sheet: "letters" })).csv);
    expect(headers).toContain("Letter number");
    expect(rows).toHaveLength(206);
    expect(cells((await lib.approvalsSheet(office, { sheet: "letters", kind: "FIRE_SAFETY" })).csv)).toHaveLength(2);
    expect(await db.auditLog.count({ where: { schoolId: school, action: "approvals.export" } })).toBe(2);
  });
  it("the page's link asks for a workbook, and the door gives one", async () => {
    who.ctx = office;
    expect(await render({ q: "nmc/fire" })).toContain("/api/v1/approvals/export?sheet=letters&amp;format=xlsx&amp;q=nmc%2Ffire");
    const { GET } = await import("@/app/api/v1/approvals/export/route");
    const { parseXlsx } = await import("@/lib/xlsx");
    const answer = await GET(get("/export?sheet=letters&format=xlsx&q=nmc%2Ffire"));
    expect(answer.headers.get("content-disposition")).toContain("approvals.xlsx");
    const text = JSON.stringify(await parseXlsx(new Uint8Array(await answer.arrayBuffer())));
    expect(text).toContain("NMC/FIRE/7");
    expect(text).not.toContain("ZZ paper");
  });
});

describe("who may open it", () => {
  let school = "";
  let office: ActiveContext;
  let theirs = "";
  beforeAll(async () => {
    school = await college("Doors");
    office = await person(school, "ADMIN");
    theirs = (await save(await person(await college("Neighbour"), "ADMIN"), { letterNumber: "EOA/THEIRS" })).id;
  });
  const doors = async () => ({ ...(await import("@/app/api/v1/approvals/route")), one: (await import("@/app/api/v1/approvals/[approvalId]/route")).GET, withdraw: (await import("@/app/api/v1/approvals/[approvalId]/withdraw/route")).POST, sheet: (await import("@/app/api/v1/approvals/export/route")).GET });

  it("the office and the coordinator write, the principal reads, and no other role opens a door", async () => {
    const d = await doors();
    const own = await save(office, { letterNumber: "EOA/OWN" });
    const asked = async (ctx: ActiveContext) => {
      who.ctx = ctx;
      return [(await d.GET(get(""))).status, (await d.one(get(`/${own.id}`), params(own.id))).status, (await d.sheet(get("/export?sheet=seats"))).status, (await d.POST(post("", { kind: "OCCUPANCY", body: "LOCAL_AUTHORITY", letterNumber: "NMC/OCC/1" }))).status, (await d.withdraw(post(`/${own.id}/withdraw`, { reason: "x" }), params(own.id))).status];
    };
    expect(await asked(office)).toEqual([200, 200, 200, 200, 422]);
    expect(await asked(await person(school, "IQAC"))).toEqual([200, 200, 200, 200, 422]);
    expect(await asked(await person(school, "PRINCIPAL"))).toEqual([200, 200, 200, 403, 403]);
    for (const role of ["HOD", "FACULTY", "ACCOUNTS", "EXAM_CONTROLLER", "TPO", "STUDENT", "LIBRARIAN"]) expect(await asked(await person(school, role)), role).toEqual([403, 403, 403, 403, 403]);
    // Two people sent the same certificate above: one row.
    expect(await db.collegeApproval.count({ where: { schoolId: school, kind: "OCCUPANCY" } })).toBe(1);
  });

  it("the library refuses by itself, as a form's action comes to it by no door", async () => {
    const own = (await lib.approvals(office, { q: "EOA/OWN" })).letters[0]!;
    const no = { key: "access.wrongRoleForThisAction" };
    for (const role of ["HOD", "FACULTY"]) {
      const ctx = await person(school, role);
      for (const work of [() => lib.approvals(ctx), () => lib.oneApproval(ctx, own.id), () => lib.approvalsSheet(ctx, { sheet: "seats" }), () => save(ctx, {}), () => lib.withdrawApproval(ctx, own.id, "Not theirs to withdraw")]) await expect(work(), role).rejects.toMatchObject(no);
    }
    const head = await person(school, "PRINCIPAL");
    expect((await lib.approvals(head)).canWrite).toBe(false);
    for (const work of [() => save(head, {}), () => lib.withdrawApproval(head, own.id, "Read only"), () => lib.approvalCourses(head)]) await expect(work()).rejects.toMatchObject(no);
    expect((await lib.oneApproval(office, own.id)).state).toBe("GRANTED");
  });

  it("another college's letter is not found, to read, to change or to withdraw", async () => {
    const d = await doors();
    who.ctx = office;
    expect((await d.one(get(`/${theirs}`), params(theirs))).status).toBe(404);
    expect((await d.POST(post("", { ...letter({ letterNumber: "EOA/TAKEN" }), id: theirs }))).status).toBe(404);
    expect((await d.withdraw(post(`/${theirs}/withdraw`, { reason: "Not mine to withdraw" }), params(theirs))).status).toBe(404);
    expect(await db.collegeApproval.findUniqueOrThrow({ where: { id: theirs }, select: { state: true, letterNumber: true } })).toEqual({ state: "GRANTED", letterNumber: "EOA/THEIRS" });
    const p = await programme((await db.collegeApproval.findUniqueOrThrow({ where: { id: theirs }, select: { schoolId: true } })).schoolId, "ZZTHR", "AICTE", 60);
    await expect(save(office, { seats: [{ programmeId: p.id, seats: 60 }] })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a school is refused at every door and has no page", async () => {
    const at = await college("School", { kind: "SCHOOL" });
    const admin = await person(at, "ADMIN");
    for (const e of DOORS) await expect(gateRequest(`${e.method} ${e.path.replace("{approvalId}", theirs)}`, { role: "ADMIN", schoolId: at }), `${e.method} ${e.path}`).rejects.toMatchObject({ code: "NOT_FOUND" });
    for (const work of [() => lib.approvals(admin), () => lib.oneApproval(admin, theirs), () => save(admin, {}), () => lib.withdrawApproval(admin, theirs, "None of ours"), () => lib.approvalsSheet(admin, { sheet: "letters" })]) await expect(work()).rejects.toMatchObject({ name: expect.stringMatching(/Error/) });
    expect(await rowsOf(at)).toBe(0);
    who.ctx = admin;
    await expect(render()).rejects.toThrow("NOT FOUND PAGE");
  });

  it("the pages: the office is given the forms, the principal the letter alone, and neither is asked for a student's details", async () => {
    const { default: One } = await import("@/app/(app)/admin/approvals/[approvalId]/page");
    const { default: New } = await import("@/app/(app)/admin/approvals/new/page");
    const own = (await lib.approvals(office, { q: "EOA/OWN" })).letters[0]!;
    who.ctx = office;
    const mine = draw(await One(params(own.id)));
    expect(mine).toContain("Withdraw this entry");
    expect(mine).toContain("EOA/OWN");
    const blank = draw(await New());
    expect(blank).toContain("Write no student&#x27;s name or details here");
    expect(blank).not.toMatch(/aadhaar|disabilit|religion|passport/i);
    expect(await render()).toContain('href="/admin/approvals/new"');
    who.ctx = await person(school, "PRINCIPAL");
    const read = draw(await One(params(own.id)));
    expect(read).toContain("EOA/OWN");
    expect(read).not.toContain("<form");
    expect(await render()).not.toContain('href="/admin/approvals/new"');
    await expect(One(params(theirs))).rejects.toThrow("NOT FOUND PAGE");
  });
});

describe("the words", () => {
  it("every coded value has its word in English, Hindi and Marathi, and no word is left over", () => {
    const lists = { kind: c.APPROVAL_KINDS, body: c.APPROVAL_BODIES, purpose: c.APPROVAL_PURPOSES, state: c.APPROVAL_STATES, standing: c.APPROVAL_STANDINGS };
    for (const locale of ["en", "hi", "mr"] as const) for (const [group, codes] of Object.entries(lists)) expect(Object.keys((DICTIONARIES[locale].approvals as unknown as Record<string, object>)[group]!).sort(), `${locale} ${group}`).toEqual([...codes].sort());
  });
  it("each kind of paper is given by somebody", () => {
    expect(Object.values(c.APPROVAL_BODIES_OF).every((b) => b.length > 0)).toBe(true);
  });
});
