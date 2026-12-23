/**
 * One answer to "how many seats has this course in this session" (approvals-register.md, section 8, cases 1 to 4 and 15):
 * the lowest of the latest letters on file, else the number typed, naming the letter that is missing. Asked by admission
 * and its offers, the councils' returns, the accreditation figures, the courses page and its door, the operator's list and
 * the phone.
 *
 * Scratch ZZ colleges of this suite's own, removed afterwards by the ids collected here. The clock stands at 23 December
 * 2026, so that the sessions do not move with the day the suite runs.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { academicsStructureSchema, operatorCollegesSchema } from "@edulink/contracts";
import * as academics from "@/lib/academics";
import { approvedSeats, typedSeats } from "@/lib/approval-seats";
import { admitStudent, approveSupernumerary, offerSeat, saveRound } from "@/lib/college-admissions";
import { councilDocument, nbaFacts } from "@/lib/council-filings";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { gatherFacts, nirfFacts, rankingBasis, rankingOf } from "@/lib/iqac-facts";
import { evaluate } from "@/lib/iqac-rules";
import { listColleges } from "@/lib/operator-college";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies } from "../tests/stubs/next-headers";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", async (actual) => ({ ...(await actual<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (actual) => ({ ...(await actual<typeof import("next/navigation")>()), redirect: (to: string) => { throw new Error(`WENT ${to}`); }, usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));
vi.mock("@/lib/i18n", async (actual) => ({ ...(await actual<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/lib/tenancy", async (actual) => ({ ...(await actual<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));

vi.stubGlobal("React", React);
const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const NOW = new Date("2026-12-23T06:00:00.000Z");
const schools: string[] = [];
const users: string[] = [];
const id = () => `zzgcp${randomUUID().replaceAll("-", "")}`;
const T = translator("en");
let n = 0;

async function college(name: string, streams: string[] = []): Promise<string> {
  n += 1;
  const s = await db.school.create({ data: { name: `ZZ Gap capacity ${name} ${STAMP}`, slug: `zz-gap-capacity-${n}-${STAMP}`, code: `ZGCP${n}${TAIL}`, contactEmail: `zz-gap-capacity-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", region: "Maharashtra", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(streams) }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "ADMISSIONS", "IQAC", "FEES"].map((module) => ({ schoolId: s.id, module })) });
  return s.id;
}
async function programme(schoolId: string, code: string, intake: number, o: { durationYears?: number; regulator?: string; stream?: string } = {}) {
  const departmentId = (await db.department.create({ data: { schoolId, code: `D${code}`, name: `ZZ Department ${code}` }, select: { id: true } })).id;
  const p = (await db.programme.create({ data: { schoolId, departmentId, code, name: `ZZ ${code}`, level: "UG", durationYears: o.durationYears ?? 4, intake, regulator: o.regulator ?? "AICTE", stream: o.stream ?? null }, select: { id: true } })).id;
  const scheme = (await db.scheme.create({ data: { schoolId, programmeId: p, name: `ZZ scheme ${code}`, effectiveYear: 2015 }, select: { id: true } })).id;
  return { id: p, intake, scheme, departmentId };
}
type Letter = { body: string; kind?: string; state?: string; date?: string | null; from?: number | null; to?: number | null; until?: string | null; number?: string | null; seats: Record<string, number | null> };
const KIND: Record<string, string> = { UNIVERSITY: "AFFILIATION_YEARLY", STATE: "STATE_PERMISSION" };
async function letter(schoolId: string, l: Letter): Promise<string> {
  const row = await db.collegeApproval.create({
    data: {
      schoolId, kind: l.kind ?? KIND[l.body] ?? "COUNCIL_YEARLY", body: l.body, state: l.state ?? "GRANTED", letterNumber: l.number === undefined ? `ZZ/${l.body}` : l.number, letterDate: l.date === undefined ? "2026-04-30" : l.date,
      fromSession: l.from ?? null, toSession: l.to ?? null, validUntil: l.until ?? null, createdByUserId: "zz-gap-capacity",
      seats: { create: Object.entries(l.seats).map(([programmeId, seats]) => ({ schoolId, programmeId, seats })) },
    },
    select: { id: true },
  });
  return row.id;
}
async function person(schoolId: string, role: "ADMIN" | "PRINCIPAL" | "HOD"): Promise<ActiveContext> {
  const user = id();
  await db.user.create({ data: { id: user, name: `ZZ Gap capacity ${role}`, email: `${user}@test.invalid`, prefs: "{}" } });
  users.push(user);
  const membershipId = (await db.membership.create({ data: { userId: user, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
  return { sessionId: "zz", membershipId, schoolId, role, user: { id: user, name: "ZZ Gap capacity", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false } } as unknown as ActiveContext;
}
async function enrol(schoolId: string, p: { id: string; scheme: string }, count: number, year: number) {
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id() }));
  await db.user.createMany({ data: rows.map((r, i) => ({ id: r.user, name: `ZZ Gap capacity ${year} ${i + 1}`, email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId, role: "STUDENT", status: "ACTIVE" })) });
  await db.studentProgramme.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, programmeId: p.id, schemeId: p.scheme, entryYear: year, yearOfStudy: Math.min(4, 2026 - year + 1) })) });
  await db.programmeEnrolment.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, programmeId: p.id, yearOfEntry: year, category: "OPEN", quota: "CAP", status: "ACTIVE", seatKind: "OPEN" })) });
}

/** An application at the step named; ADMITTED ones stand for the students already in. */
let number = 0;
const VERIFIED = JSON.stringify({ marksheets: { required: true, fileId: "zz", status: "VERIFIED", note: null } });
const applicationRow = (schoolId: string, roundId: string, programmeId: string, status: string, extra: Record<string, unknown> = {}) => {
  number += 1;
  return { schoolId, roundId, programmeId, number, applicantName: `ZZ ${number} Capacity`, category: "OPEN", socialCategory: "GENERAL", seatKind: "OPEN", quota: "INSTITUTE", status, birthdate: new Date("2006-05-20T00:00:00Z"), antiRaggingStudentAt: NOW, antiRaggingParentAt: NOW, documentsJson: VERIFIED, ...extra };
};
const application = async (...a: Parameters<typeof applicationRow>) => (await db.collegeApplication.create({ data: applicationRow(...a) as never, select: { id: true } })).id;
const already = (schoolId: string, roundId: string, programmeId: string, count: number) => db.collegeApplication.createMany({ data: Array.from({ length: count }, () => applicationRow(schoolId, roundId, programmeId, "ADMITTED")) as never });
async function refused(p: Promise<unknown>): Promise<{ key: string; words: string }> {
  try {
    await p;
    return { key: "went through", words: "" };
  } catch (e) {
    const { key, vars } = e as { key?: string; vars?: Record<string, string | number> };
    return { key: key ?? String(e), words: key ? T(key as Parameters<typeof T>[0], vars as never) : "" };
  }
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterAll(async () => {
  vi.useRealTimers();
  if (schools.length) {
    const members = await db.membership.findMany({ where: { schoolId: { in: schools } }, select: { userId: true } });
    await db.notification.deleteMany({ where: { schoolId: { in: schools } } });
    await db.session.deleteMany({ where: { userId: { in: members.map((m) => m.userId) } } });
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
    users.push(...members.map((m) => m.userId));
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: [...new Set(users)] } } });
  await db.$disconnect();
}, 600_000);

describe("the rule: the lowest of the latest letters on file, else the number typed", () => {
  let c = "";
  let p = { id: "", intake: 0, scheme: "", departmentId: "" };
  let q = p;
  beforeAll(async () => {
    c = await college("Rule");
    p = await programme(c, "ZZR", 120);
    q = await programme(c, "ZZQ", 30, { regulator: "UGC" });
  });
  const wipe = () => db.collegeApproval.deleteMany({ where: { schoolId: c } });
  const at = async (year: number, of = p) => (await approvedSeats(c))(of, year);

  it("no letter: the number typed, and both letters named as missing; a course under the UGC has no council letter to miss", async () => {
    expect(await at(2026)).toEqual({ seats: 120, letter: null, letterOn: null, typed: false, from: "typed", approvalId: null, body: null, missing: ["AICTE", "UNIVERSITY"], given: [] });
    expect((await at(2026, q)).missing).toEqual(["UNIVERSITY"]);
  });
  it("AICTE 120 and the university 60 give 60 by the university's letter; a State permission for 40 gives 40, and its absence is never named", async () => {
    await letter(c, { body: "AICTE", from: 2027, to: 2027, seats: { [p.id]: 120 } });
    expect(await at(2027)).toMatchObject({ seats: 120, from: "letter", body: "AICTE", missing: ["UNIVERSITY"] });
    const u = await letter(c, { body: "UNIVERSITY", from: 2027, to: 2027, number: "U/2027/9", date: "2027-05-31", seats: { [p.id]: 60 } });
    expect(await at(2027)).toEqual({ seats: 60, letter: "U/2027/9", letterOn: "2027-05-31", typed: false, from: "letter", approvalId: u, body: "UNIVERSITY", missing: [], given: [expect.objectContaining({ body: "AICTE", seats: 120 }), { body: "UNIVERSITY", seats: 60, letter: "U/2027/9" }] });
    await letter(c, { body: "STATE", from: 2027, seats: { [p.id]: 40 } });
    expect(await at(2027)).toMatchObject({ seats: 40, body: "STATE" });
    // The other course is in none of them: a letter that leaves a course out says nothing of it.
    expect(await at(2027, q)).toMatchObject({ seats: 30, from: "typed", missing: ["UNIVERSITY"] });
    await wipe();
  });
  it("a letter for 2026-27 to 2028-29 answers for all three and not for 2029-30; a later one for 2027-28 alone gives 120, 90, 120", async () => {
    await db.programme.update({ where: { id: p.id }, data: { intake: 75 } });
    const now = { ...p, intake: 75 };
    await letter(c, { body: "AICTE", from: 2026, to: 2028, date: "2026-04-30", seats: { [p.id]: 120 } });
    const read = async () => Promise.all([2025, 2026, 2027, 2028, 2029].map(async (y) => { const s = await at(y, now); return [s.seats, s.from]; }));
    expect(await read()).toEqual([[75, "typed"], [120, "letter"], [120, "letter"], [120, "letter"], [75, "typed"]]);
    await letter(c, { body: "AICTE", from: 2027, to: 2027, date: "2027-04-20", seats: { [p.id]: 90 } });
    expect((await read()).map(([s]) => s)).toEqual([75, 120, 90, 120, 75]);
    await db.programme.update({ where: { id: p.id }, data: { intake: 120 } });
    await wipe();
  });
  it("only a granted letter counts: not one planned, applied for, refused or withdrawn, nor an NBA award or a fire certificate", async () => {
    for (const state of ["PLANNED", "APPLIED", "REFUSED", "WITHDRAWN"]) await letter(c, { body: "UNIVERSITY", state, from: 2026, to: 2026, seats: { [p.id]: 10 } });
    await letter(c, { body: "NBA", kind: "NBA_AWARD", from: 2026, seats: { [p.id]: null } });
    await letter(c, { body: "FIRE_SERVICE", kind: "FIRE_SAFETY", from: 2026, seats: { [p.id]: 5 } });
    expect(await at(2026)).toMatchObject({ seats: 120, from: "typed", missing: ["AICTE", "UNIVERSITY"] });
    await wipe();
  });
  it("a letter with no last session ends with its last day; one with a course and no number is on file and limits nothing", async () => {
    await letter(c, { body: "UNIVERSITY", from: 2024, until: "2026-05-31", seats: { [p.id]: 60 } });
    expect([(await at(2025)).seats, (await at(2026)).seats]).toEqual([60, 120]);
    await letter(c, { body: "AICTE", from: 2026, seats: { [p.id]: null } });
    expect(await at(2026)).toMatchObject({ seats: 120, from: "typed", missing: ["UNIVERSITY"] });
    await wipe();
  });
  it("a letter to 30 June or 31 July 2026 with no last session was the year before's; one to 31 August gives 2026-27 too", async () => {
    for (const [until, seats] of [["2026-06-30", 120], ["2026-07-31", 120], ["2026-08-31", 60]] as const) {
      await letter(c, { body: "UNIVERSITY", from: 2024, until, seats: { [p.id]: 60 } });
      expect([until, (await at(2025)).seats, (await at(2026)).seats]).toEqual([until, 60, seats]);
      await wipe();
    }
  });
  it("another college's letter is not this one's", async () => {
    const other = await college("Neighbour");
    const o = await programme(other, "ZZN", 50);
    await letter(other, { body: "AICTE", from: 2026, seats: { [o.id]: 20 } });
    expect((await approvedSeats(other))(o, 2026).seats).toBe(20);
    expect((await approvedSeats(c))(o, 2026)).toMatchObject({ seats: 50, from: "typed" });
  });
});

describe("admission holds to it", () => {
  let c = "";
  let office: ActiveContext;
  let principal: ActiveContext;
  beforeAll(async () => {
    c = await college("Admission");
    office = await person(c, "ADMIN");
    principal = await person(c, "PRINCIPAL");
  });
  async function opened(code: string, intake: number, inAlready: number) {
    const p = await programme(c, code, intake);
    const roundId = (await saveRound(office, { programmeId: p.id, intakeYear: 2027, kind: "MERIT", name: `ZZ Capacity ${code}`, opensOn: "2026-12-01", closesOn: "2030-05-31", seats: {} } as unknown as Parameters<typeof saveRound>[1])).id;
    if (inAlready) await already(c, roundId, p.id, inAlready);
    return { p, roundId, due: () => application(c, roundId, p.id, "FEE_DUE"), asked: () => application(c, roundId, p.id, "SCRUTINY") };
  }

  it("AICTE 120, the university 60: the 60th gets in, the 61st is refused by the university's letter by name, and so is an offer; the principal's extra seat works and is not counted", async () => {
    const { p, due, asked } = await opened("ZZA", 120, 59);
    await letter(c, { body: "AICTE", from: 2027, to: 2027, seats: { [p.id]: 120 } });
    await letter(c, { body: "UNIVERSITY", from: 2027, to: 2027, number: "U/2027/9", seats: { [p.id]: 60 } });
    expect((await admitStudent(office, await due())).studentMembershipId).toBeTruthy();
    const over = await due();
    const no = await refused(admitStudent(office, over));
    expect(no.key).toBe("collegeOffice.refuseLetterFull");
    expect(no.words).toBe("Seats of ZZ ZZA in 2027-28 by the letter of the university (U/2027/9): 60, and all are taken. The principal may approve this admission as supernumerary.");
    expect((await refused(offerSeat(office, await asked()))).key).toBe("collegeOffice.refuseLetterFull");
    await approveSupernumerary(principal, over, { reason: "ZZ ward of a serviceman" });
    expect((await admitStudent(office, over)).studentMembershipId).toBeTruthy();
    // One leaves the sixty: the place is free again, as the extra seat filled none of them.
    const one = await db.collegeApplication.findFirstOrThrow({ where: { schoolId: c, programmeId: p.id, status: "ADMITTED", admittedMembershipId: null }, select: { id: true } });
    await db.collegeApplication.update({ where: { id: one.id }, data: { status: "CANCELLED" } });
    expect((await admitStudent(office, await due())).studentMembershipId).toBeTruthy();
  });
  it("the State's permission for 40: the 41st is refused", async () => {
    const { p, due } = await opened("ZZB", 120, 39);
    for (const [body, seats] of [["AICTE", 120], ["UNIVERSITY", 60], ["STATE", 40]] as const) await letter(c, { body, from: 2027, seats: { [p.id]: seats } });
    expect((await admitStudent(office, await due())).studentMembershipId).toBeTruthy();
    expect((await refused(admitStudent(office, await due()))).words).toContain("Seats of ZZ ZZB in 2027-28 by the letter of the State (ZZ/STATE): 40, and all are taken.");
  });
  it("somebody signed in is told in words, by a letter or by a kind of seat: the words are read before the admission's transaction", async () => {
    const { p, roundId, due } = await opened("ZZH", 120, 2);
    await letter(c, { body: "UNIVERSITY", from: 2027, seats: { [p.id]: 2 } });
    const again = await due();
    __resetCookies();
    await createSession(office.user.id, { schoolId: c, role: "ADMIN" });
    try {
      expect((await refused(admitStudent(office, again))).key).toBe("collegeOffice.refuseLetterFull");
      await db.admissionRound.update({ where: { id: roundId }, data: { seatPlanJson: JSON.stringify({ OPEN: 2 }) } });
      expect((await refused(admitStudent(office, again))).key).toBe("collegeOffice.refuseKindFull");
    } finally {
      __resetCookies();
    }
  });
  it("two at once for the last seat a letter gives: one gets in", async () => {
    const { p, due } = await opened("ZZC", 120, 59);
    await letter(c, { body: "UNIVERSITY", from: 2027, seats: { [p.id]: 60 } });
    const [a, b] = [await due(), await due()];
    const both = await Promise.all([refused(admitStudent(office, a)), refused(admitStudent(office, b))]);
    expect(both.map((x) => x.key).sort()).toEqual(["collegeOffice.refuseLetterFull", "went through"]);
    expect(await db.collegeApplication.count({ where: { schoolId: c, programmeId: p.id, status: "ADMITTED" } })).toBe(60);
  });
  it("the university's letter not on file: 120 are admitted, and the refusal names the letter that is missing; with none on file the number typed holds and both are named", async () => {
    const { p, due } = await opened("ZZD", 100, 119);
    expect((await refused(admitStudent(office, await due()))).words).toBe("ZZ ZZD has admitted its intake of 100 for 2027. No letter on file gives this programme seats for 2027-28 from: AICTE, the university. The principal may approve this admission as supernumerary.");
    await letter(c, { body: "AICTE", from: 2027, to: 2027, seats: { [p.id]: 120 } });
    expect((await admitStudent(office, await due())).studentMembershipId).toBeTruthy();
    expect((await refused(admitStudent(office, await due()))).words).toContain("by the letter of AICTE (ZZ/AICTE): 120, and all are taken. No letter on file gives this programme seats for 2027-28 from: the university. The principal");
  });
  it("70 are in when the letter for 60 is entered: they stay, and no 71st gets in", async () => {
    const { p, due } = await opened("ZZE", 120, 70);
    await letter(c, { body: "UNIVERSITY", from: 2027, seats: { [p.id]: 60 } });
    expect((await refused(admitStudent(office, await due()))).key).toBe("collegeOffice.refuseLetterFull");
    expect(await db.collegeApplication.count({ where: { schoolId: c, programmeId: p.id, status: "ADMITTED" } })).toBe(70);
  });
  it("a letter with 0 seats admits nobody; 0 typed with no letter has no limit, as before", async () => {
    const { p, due } = await opened("ZZF", 0, 3);
    expect((await admitStudent(office, await due())).studentMembershipId).toBeTruthy();
    await letter(c, { body: "UNIVERSITY", from: 2027, number: null, seats: { [p.id]: 0 } });
    const no = await refused(admitStudent(office, await due()));
    expect(no.key).toBe("collegeOffice.refuseLetterNoSeats");
    expect(no.words).toBe("By the letter of the university, ZZ ZZF has no seats in 2027-28, so nobody can be admitted to them. No letter on file gives this programme seats for 2027-28 from: AICTE. The principal may approve this admission as supernumerary.");
  });
});

describe("the councils' returns", () => {
  it("a return of a past year prints that session's seats; made again it reads the letters now, and the seats filed with it stay", async () => {
    const c = await college("Pharmacy", ["PHARMACY"]);
    const p = await programme(c, "BPH", 100, { regulator: "PCI", stream: "PHARMACY" });
    await letter(c, { body: "PCI", from: 2024, to: 2025, date: "2024-04-01", seats: { [p.id]: 60 } });
    const seats = async (year: number, snapshot: "live" | "stored" = "live") => (await councilDocument(c, "PCI_INSPECTION", year, null, { snapshot } as never)).document.sections.flatMap((s) => s.table?.rows ?? []).find((r) => r[0] === "BPH")?.[2];
    expect([await seats(2025), await seats(2026)]).toEqual([60, 100]);
    await db.collegeFiling.create({ data: { schoolId: c, kind: "PCI_INSPECTION", year: 2025, format: "PDF", body: "{}", hash: "zz", figuresJson: "{}", snapshotJson: JSON.stringify({ teachers: {}, intake: { [p.id]: 100 }, placement: {} }), generatedByUserId: "zz-gap-capacity" } });
    expect([await seats(2025, "stored"), await seats(2025)]).toEqual([100, 60]);
  });
  it("the NBA report's intake is that session's, by the lowest letter", async () => {
    const c = await college("Engineering", ["ENGINEERING"]);
    const p = await programme(c, "BE", 120, { stream: "ENGINEERING" });
    await letter(c, { body: "AICTE", from: 2024, to: 2025, seats: { [p.id]: 90 } });
    await letter(c, { body: "UNIVERSITY", from: 2024, to: 2024, seats: { [p.id]: 60 } });
    const of = async (year: number) => { const f = await nbaFacts(c, p.departmentId, year); return [f.intake, f.programmes[0]!.intake, f.sarFigures.intake]; };
    expect([await of(2024), await of(2025), await of(2026)]).toEqual([[60, 60, 60], [90, 90, 90], [120, 120, 120]]);
  });
});

describe("the accreditation figures and the ranking", () => {
  let c = "";
  let p = { id: "", intake: 0, scheme: "", departmentId: "" };
  beforeAll(async () => {
    c = await college("Figures");
    p = await programme(c, "ZZG", 120);
    for (const [year, count] of [[2022, 60], [2023, 60], [2024, 60], [2025, 120], [2026, 120]] as const) await enrol(c, p, count, year);
  }, 300_000);
  const naac = async () => { const g = await gatherFacts(c, "2022-06-01", "2027-05-31", {}); return { seats: g.facts.sanctionedSeats, pct: evaluate("ENROLMENT_PCT", g.facts).value, reason: g.reasons.sanctionedSeats }; };

  it("with no letter: 420 of 600, 70 %, no letter for 5 sessions; with them 420 of 60, 60, 60, 120, 120, 100 %, and nothing to say", async () => {
    expect(await naac()).toEqual({ seats: 600, pct: 70, reason: "letters:5" });
    expect((await nirfFacts(c, await gatherFacts(c, "2024-06-01", "2027-05-31", {}))).intake).toBe(480);
    expect(rankingBasis(T, await rankingOf(c, 2026)).lines).toContain("Years of entry whose seats are the number typed on a programme, as no approval letter gives it: 4.");
    await letter(c, { body: "UNIVERSITY", from: 2022, to: 2024, date: "2022-05-31", seats: { [p.id]: 60 } });
    await letter(c, { body: "UNIVERSITY", from: 2025, to: 2026, date: "2025-05-31", seats: { [p.id]: 120 } });
    expect(await naac()).toEqual({ seats: 420, pct: 100, reason: undefined });
  });
  it("the ranking's strength is each running batch's own letter: 60, 60, 120, 120 is 360, not 480", async () => {
    const r = await rankingOf(c, 2026);
    expect(r.inputs.intake).toBe(360);
    expect(rankingBasis(T, r).lines.join(" ")).not.toContain("no approval letter");
  });
});

describe("the courses page, its door and the operator's list", () => {
  let c = "";
  let p = { id: "", intake: 0, scheme: "", departmentId: "" };
  let office: ActiveContext;
  beforeAll(async () => {
    c = await college("Shown");
    p = await programme(c, "ZZS", 120);
    await programme(c, "ZZT", 30, { regulator: "UGC" });
    office = await person(c, "ADMIN");
    await letter(c, { body: "UNIVERSITY", from: 2026, to: 2026, number: "U/2026/9", seats: { [p.id]: 60 } });
  });
  const typedNow = async () => {
    const { intake: own } = await db.programme.findUniqueOrThrow({ where: { id: p.id }, select: { intake: true } });
    const typedOf = await typedSeats(c);
    return { own, years: [2025, 2026].map((y) => typedOf({ id: p.id, intake: own }, y).seats) };
  };

  it("the door gives this session's seats and where they come from", async () => {
    const answer = academicsStructureSchema.parse(academics.structureForPhones(await academics.academicsStructure(office)));
    expect(answer.programmes.map((x) => [x.code, x.intake, x.seatsFrom])).toEqual([["ZZS", 60, "letter"], ["ZZT", 30, "typed"]]);
  });
  it("a head of department reads it, a stranger to the college and another role do not", async () => {
    expect((await academics.academicsStructure(await person(c, "HOD"))).programmes[0]).toMatchObject({ intake: 60, seatsFrom: "letter" });
    await expect(academics.academicsStructure({ ...office, role: "STUDENT" } as ActiveContext)).rejects.toMatchObject({ key: "access.wrongRoleForThisAction" });
    await expect(academics.programmeSeats({ ...office, role: "ACCOUNTS" } as ActiveContext)).rejects.toMatchObject({ key: "access.wrongRoleForThisAction" });
  });
  it("the page says what holds and which letter is missing, and its form still shows the number typed", async () => {
    who.ctx = office;
    const { default: ProgrammesPage } = await import("@/app/(app)/admin/academics/programmes/page");
    const page = renderToStaticMarkup((await ProgrammesPage({ searchParams: Promise.resolve({}) })) as React.ReactElement).replaceAll("&#x27;", "'");
    expect(page).toContain("4 years · intake 60");
    expect(page).toContain("Seats in 2026-27: 60, by the letter of the university (U/2026/9). No letter on file gives this programme seats for 2026-27 from: AICTE.");
    expect(page).toContain("Seats in 2026-27: 30, the number typed on the programme. No letter on file gives this programme seats for 2026-27 from: the university.");
    expect(page).toContain("2025-26: 120 · 2026-27: 60 (letter of the university, U/2026/9)");
    expect(page).toMatch(new RegExp(`value="${p.id}"[\\s\\S]*?name="seats2026"[^>]*value="120"|value="${p.id}"[\\s\\S]*?value="120"[^>]*name="seats2026"`));
  });
  it("saving the exits, the regulator or the seats never writes a letter's number over the one typed", async () => {
    who.ctx = office;
    const { saveProgrammeExitsAction, saveProgrammeRegulatorAction } = await import("@/app/(app)/admin/academics/actions");
    const form = new FormData();
    form.set("id", p.id);
    expect(await saveProgrammeExitsAction(FORM_IDLE, form)).toMatchObject({ ok: true });
    form.set("regulator", "AICTE");
    expect(await saveProgrammeRegulatorAction(FORM_IDLE, form)).toMatchObject({ ok: true });
    expect(await typedNow()).toEqual({ own: 120, years: [120, 120] });
    // An older year typed alone keeps this year's own typed number, not the letter's 60.
    expect(await academics.saveProgrammeIntake(office, { programmeId: p.id, years: [{ year: 2025, seats: 90, letter: null, letterOn: null }] })).toEqual({ intake: 120 });
    expect(await typedNow()).toEqual({ own: 120, years: [90, 120] });
    // And a changed number writes the year before as it was typed.
    await academics.saveProgramme(office, { id: p.id, departmentId: p.departmentId, code: "ZZS", name: "ZZ ZZS", level: "UG", durationYears: 4, intake: 110, regulator: "AICTE", exitPoints: [] });
    expect(await typedNow()).toEqual({ own: 110, years: [90, 110] });
    expect((await approvedSeats(c))(p, 2026)).toMatchObject({ seats: 60, from: "letter" });
  });
  it("the operator's list reads the same seats and says where they come from; nothing of the letters goes with them", async () => {
    const user = id();
    await db.user.create({ data: { id: user, name: "ZZ Gap capacity operator", email: `${user}@test.invalid`, prefs: "{}", isSuperuser: true } });
    users.push(user);
    const operator = { user: { id: user, isSuperuser: true, email: `${user}@test.invalid` } } as unknown as ActiveContext;
    const answer = operatorCollegesSchema.parse(await listColleges(operator, { schoolIds: [c] }));
    expect(answer.items[0]).toMatchObject({ intake: 90, programmes: [{ code: "ZZS", name: "ZZ ZZS", intake: 60, seatsFrom: "letter" }, { code: "ZZT", name: "ZZ ZZT", intake: 30, seatsFrom: "typed" }] });
    expect(JSON.stringify(answer)).not.toContain("U/2026/9");
    await db.operatorAccess.deleteMany({ where: { userId: user } });
  });
});
