/**
 * THE FEE LINES OF A COLLEGE, four faults of the review of 22 December 2026, each with its entry's own figures:
 * a concession approved after a part payment (EXTRA-M01; since the owner's decision of that day a credit on the term, gap-credit.test.ts), the yearly raise that
 * charged a second-year student the first year's fee (MONEY-03), the finance table that counted scholarship money
 * twice (MONEY-07) and the chosen name on receipts and money sheets (EXTRA-M11).
 *
 * A scratch ZZ college (and, for one guard, a ZZ school) of this suite's own, removed by id in afterAll.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { createCollegeStructure, grantCollegeConcession, pendingConcessions, raiseDemands, yearsToConfirm } from "@/lib/college-fees";
import { accountsReport, financeTable } from "@/lib/accounts";
import { recordCounterPayment } from "@/lib/fees-payments";
import { collectionsExport, outstandingExport } from "@/lib/fees-reports";
import { createClaim, reconciliationSheet, updateClaim } from "@/lib/scholarships";
import { decideConcessionAction, raiseDemandsAction } from "@/app/(app)/accounts/actions";
import ConcessionsPage from "@/app/(app)/accounts/concessions/page";
import StructuresPage from "@/app/(app)/accounts/structures/page";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

(globalThis as { React?: typeof React }).React = React;
const draw = async (page: (p: { searchParams: Promise<object> }) => Promise<React.ReactElement>) => renderToStaticMarkup(React.createElement(ToastProvider, null, await page({ searchParams: Promise.resolve({}) })));

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gapfeelines-${who}-${STAMP}@test.invalid`;
const R = (rupees: number) => rupees * 100;
const LEGAL = "Siddharth Ramesh Patil";
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];

async function as(who: string, role: string, school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  const session = await getSession();
  if (!session?.membershipId) throw new Error(`no session for ${who} as ${role}`);
  return session;
}
const desk = () => as("accounts", "ACCOUNTS");

async function person(who: string, role: string, name: string, school = "college", extra: object = {}): Promise<void> {
  ids[who] = (await db.user.create({ data: { name, email: MAIL(who), prefs: "{}", ...extra }, select: { id: true } })).id;
  users.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZZGF${who}${STAMP}`.slice(0, 24) } : {}) }, select: { id: true } })).id;
}
const ADULT = { isMinor: false, birthdate: new Date("2006-01-01T00:00:00Z") };

/** A student of a programme, entered in `entry`, their seat saved as `seatYear` (none when null). */
async function student(who: string, programme: string, name: string, entry: number, seatYear: number | null, extra: object = {}): Promise<void> {
  await person(who, "STUDENT", name, "college", { ...ADULT, ...extra });
  await db.programmeEnrolment.create({ data: { schoolId: ids.college!, studentMembershipId: ids[`${who}M`]!, programmeId: ids[programme]!, yearOfEntry: entry, category: "OPEN", quota: "CAP" } });
  if (seatYear !== null) await db.studentProgramme.create({ data: { schoolId: ids.college!, studentMembershipId: ids[`${who}M`]!, programmeId: ids[programme]!, schemeId: ids[`${programme}Scheme`]!, entryYear: entry, yearOfStudy: seatYear, semester: seatYear * 2 - 1 } });
}

async function programme(key: string, code: string): Promise<void> {
  ids[key] = (await db.programme.create({ data: { schoolId: ids.college!, departmentId: ids.dept!, code, name: `ZZ Gap feelines ${code}`, level: "UG", durationYears: 4, regulator: "UGC" }, select: { id: true } })).id;
  ids[`${key}Scheme`] = (await db.scheme.create({ data: { schoolId: ids.college!, programmeId: ids[key]!, name: `ZZ ${code} 2024`, effectiveYear: 2024 }, select: { id: true } })).id;
}

const structure = async (programmeKey: string, yearOfStudy: number, academicYearId: string, dueDateKey: string, rupees: number) =>
  createCollegeStructure(await desk(), { academicYearId, programmeId: ids[programmeKey]!, yearOfStudy, category: "OPEN", approvalRef: "ZZ/FRA/9", name: `ZZ ${programmeKey} Y${yearOfStudy}`, terms: [{ label: "ZZ Year fee", dueDateKey, lines: [{ headId: ids.tuition!, amountPaise: R(rupees) }] }], lateFeeSlabs: [] });

const form = (fields: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
const demand = (who: string, academicYearId: string) => db.feeDemand.findFirst({ where: { studentMembershipId: ids[`${who}M`], academicYearId }, select: { grossPaise: true, concessionPaise: true, netPaise: true, paidPaise: true, status: true } });

beforeAll(async () => {
  ids.college = (await db.school.create({ data: { name: `ZZ Gap feelines College ${STAMP}`, slug: `zz-gap-feelines-${STAMP}`, code: `ZZGF${STAMP}`, contactEmail: MAIL("office"), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
  schools.push(ids.college);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "SCHOLARSHIPS"].map((module) => ({ schoolId: ids.college!, module })) });
  await person("accounts", "ACCOUNTS", "ZZ Gap feelines Accounts");
  await person("principal", "PRINCIPAL", "ZZ Gap feelines Principal");
  const year = async (start: number, isCurrent: boolean) => (await db.academicYear.create({ data: { schoolId: ids.college!, name: `${start}–${(start + 1) % 100}`, startDate: new Date(`${start}-06-01T00:00:00Z`), endDate: new Date(`${start + 1}-05-31T00:00:00Z`), isCurrent }, select: { id: true } })).id;
  ids.y25 = await year(2025, false);
  ids.y26 = await year(2026, true);
  ids.y27 = await year(2027, false);
  ids.dept = (await db.department.create({ data: { schoolId: ids.college!, code: "PHY", name: "ZZ Gap feelines Physics" }, select: { id: true } })).id;
  ids.tuition = (await db.feeHead.create({ data: { schoolId: ids.college!, name: "ZZ Tuition", code: "TUI", kind: "TUITION" }, select: { id: true } })).id;
  await programme("conc", "ZZCON");
  await programme("moves", "ZZMOV");
  await programme("aided", "ZZAID");
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("EXTRA-M01: a concession approved after a part payment is said to be what it is", () => {
  it("Rs 80,000 asked, Rs 10,000 paid, Rs 20,000 forgiven: the principal and the desk are told on which term it is a credit, and the receipt stands", async () => {
    await structure("conc", 1, ids.y26!, "2026-07-15", 80_000);
    await student("conceded", "conc", "ZZ Gap Conceded", 2026, 1);
    await raiseDemands(await desk(), { programmeId: ids.conc! });
    const paid = await recordCounterPayment(await desk(), { studentMembershipId: ids.concededM!, amountPaise: R(10_000), method: "CASH" });
    const receiptBefore = await db.feeReceipt.findUniqueOrThrow({ where: { id: paid.receiptId }, select: { serial: true, snapshotJson: true } });
    const asked = await grantCollegeConcession(await desk(), { studentMembershipId: ids.concededM!, headId: null, kind: "AMOUNT", value: R(20_000), reason: "ZZ hardship", authority: "ZZ Governing body" });
    expect(asked).toMatchObject({ approvalStatus: "PENDING", valuePaise: R(20_000) });
    const waiting = (await pendingConcessions(await as("principal", "PRINCIPAL"))).items.find((c) => c.id === asked.id);

    await as("principal", "PRINCIPAL");
    const drawn = await draw(ConcessionsPage);
    const answer = await decideConcessionAction(FORM_IDLE, form({ concessionId: asked.id, approve: "1", back: "/accounts/concessions" }));
    expect(answer.ok).toBe(true);
    // Rs 60,000 is asked now, of which Rs 10,000 is paid (the owner's decision of 22 December 2026).
    expect(await demand("conceded", ids.y26!)).toMatchObject({ grossPaise: R(80_000), netPaise: R(60_000), paidPaise: R(10_000), status: "PART" });
    expect(answer.message).not.toBe(t("collegeOffice.concessionApproved"));
    expect(answer.message).toBe(t("collegeOffice.concessionCredited", { amount: "₹20,000", terms: "ZZ Year fee" }));
    // …and the principal is told so before deciding, and the desk when the word comes back.
    expect(waiting?.onPaidTermsPaise).toBe(R(20_000));
    expect(drawn).toContain(t("collegeOffice.concessionOnPaidTerms", { amount: "₹20,000" }));
    const told = await db.notification.findFirst({ where: { userId: ids.accounts, schoolId: ids.college }, orderBy: { createdAt: "desc" }, select: { title: true, body: true } });
    expect(told?.body).toContain("ZZ Year fee");
    expect(await db.feeReceipt.findUniqueOrThrow({ where: { id: paid.receiptId }, select: { serial: true, snapshotJson: true } })).toEqual(receiptBefore);
  });

  it("a concession within the office's limit says the same to the desk that grants it, and one on an unpaid term is applied as before", async () => {
    const small = await grantCollegeConcession(await desk(), { studentMembershipId: ids.concededM!, headId: null, kind: "AMOUNT", value: R(1_000), reason: "ZZ sibling", authority: "ZZ Governing body" });
    expect(small.approvalStatus).toBe("APPROVED");
    // Its own Rs 1,000, not the Rs 20,000 of the concession before it as well.
    expect(small.creditTerms).toEqual([{ label: "ZZ Year fee", creditPaise: R(1_000), overPaise: 0 }]);
    await student("unpaid", "conc", "ZZ Gap Unpaid", 2026, 1);
    await raiseDemands(await desk(), { programmeId: ids.conc! });
    const clean = await grantCollegeConcession(await desk(), { studentMembershipId: ids.unpaidM!, headId: null, kind: "AMOUNT", value: R(1_000), reason: "ZZ sibling", authority: "ZZ Governing body" });
    expect(clean).toMatchObject({ approvalStatus: "APPROVED", keptTerms: [], creditTerms: [] });
    expect((await demand("unpaid", ids.y26!))?.netPaise).toBe(R(79_000));
  });
});

describe("EXTRA-M01: two terms, the first paid on", () => {
  it("only the paid term is named, with its own part; a later concession that the paid term has no share in is simply applied", async () => {
    await programme("two", "ZZTWO");
    const lab = (await db.feeHead.create({ data: { schoolId: ids.college!, name: "ZZ Lab", code: "LAB", kind: "OTHER" }, select: { id: true } })).id;
    await createCollegeStructure(await desk(), { academicYearId: ids.y26!, programmeId: ids.two!, yearOfStudy: 1, category: "OPEN", approvalRef: "ZZ/FRA/9", name: "ZZ two terms", terms: [{ label: "ZZ Term 1", dueDateKey: "2026-07-15", lines: [{ headId: ids.tuition!, amountPaise: R(40_000) }] }, { label: "ZZ Term 2", dueDateKey: "2027-01-15", lines: [{ headId: ids.tuition!, amountPaise: R(40_000) }, { headId: lab, amountPaise: R(5_000) }] }], lateFeeSlabs: [] });
    await student("two1", "two", "ZZ Gap Two terms", 2026, 1);
    await raiseDemands(await desk(), { programmeId: ids.two! });
    await recordCounterPayment(await desk(), { studentMembershipId: ids.two1M!, amountPaise: R(10_000), method: "CASH" });
    const flat = await grantCollegeConcession(await desk(), { studentMembershipId: ids.two1M!, headId: null, kind: "AMOUNT", value: R(1_000), reason: "ZZ sibling", authority: "ZZ Governing body" });
    expect(flat).toMatchObject({ approvalStatus: "APPROVED", creditTerms: [{ label: "ZZ Term 1", creditPaise: R(1_000), overPaise: 0 }] });
    const labOnly = await grantCollegeConcession(await desk(), { studentMembershipId: ids.two1M!, headId: lab, kind: "AMOUNT", value: R(500), reason: "ZZ lab", authority: "ZZ Governing body" });
    expect(labOnly).toMatchObject({ approvalStatus: "APPROVED", creditTerms: [] });
    const nets = await db.feeDemand.findMany({ where: { studentMembershipId: ids.two1M }, orderBy: { dueDate: "asc" }, select: { netPaise: true } });
    expect(nets.map((n) => n.netPaise)).toEqual([R(39_000), R(43_500)]);
    // Off the roll of the programme, so that the college-wide raise below counts its own students alone.
    await db.programmeEnrolment.updateMany({ where: { studentMembershipId: ids.two1M!, schoolId: ids.college! }, data: { status: "LEFT" } });
  });
});

describe("MONEY-03: the yearly raise asks before it charges a year of study that the year of entry does not give", () => {
  it("entered in 2026, the seat still first year when the 2027-28 fees are raised: not charged the first year's Rs 1,00,000, and named", async () => {
    await structure("moves", 1, ids.y27!, "2027-07-15", 100_000);
    await structure("moves", 2, ids.y27!, "2027-07-15", 90_000);
    await student("stale", "moves", "ZZ Gap Stale", 2026, 1);
    await student("fresher", "moves", "ZZ Gap Fresher", 2027, 1);
    await student("noseat", "moves", "ZZ Gap Noseat", 2026, null);
    const r = await raiseDemands(await desk(), { academicYearId: ids.y27!, programmeId: ids.moves! });
    expect((await demand("stale", ids.y27!))?.netPaise).toBeUndefined();
    expect(r.yearDiffers).toEqual([{ studentMembershipId: ids.staleM, name: "ZZ Gap Stale", savedYear: 1, yearByEntry: 2 }]);
    expect({ assigned: r.assigned, refused: r.refused }).toEqual({ assigned: 2, refused: 0 });
    expect((await demand("fresher", ids.y27!))?.netPaise).toBe(R(100_000));
    expect((await demand("noseat", ids.y27!))?.netPaise).toBe(R(90_000));
  });

  it("the seat moved, the next raise charges the second year's Rs 90,000", async () => {
    await db.studentProgramme.update({ where: { studentMembershipId: ids.staleM! }, data: { yearOfStudy: 2, semester: 3 } });
    const r = await raiseDemands(await desk(), { academicYearId: ids.y27!, programmeId: ids.moves! });
    expect(r).toMatchObject({ assigned: 1, unchanged: 2, yearDiffers: [] });
    expect((await demand("stale", ids.y27!))?.netPaise).toBe(R(90_000));
  });

  it("a repeater the office confirms is charged the saved year, and is not asked about again", async () => {
    await student("repeats", "moves", "ZZ Gap Repeats", 2026, 1);
    const held = await raiseDemands(await desk(), { academicYearId: ids.y27!, programmeId: ids.moves! });
    expect(held.yearDiffers.map((s) => s.studentMembershipId)).toEqual([ids.repeatsM]);
    const done = await raiseDemands(await desk(), { academicYearId: ids.y27!, programmeId: ids.moves!, yearConfirmedFor: [ids.repeatsM!] });
    expect(done).toMatchObject({ assigned: 1, yearDiffers: [] });
    expect((await demand("repeats", ids.y27!))?.netPaise).toBe(R(100_000));
    expect(await raiseDemands(await desk(), { academicYearId: ids.y27!, programmeId: ids.moves! })).toMatchObject({ assigned: 0, unchanged: 4, yearDiffers: [] });
  });

  it("the page names who waits before the raise, takes the office's ticks, and says how many were refused for money already paid", async () => {
    await structure("moves", 1, ids.y26!, "2026-07-15", 100_000);
    await structure("moves", 2, ids.y26!, "2026-07-15", 90_000);
    // Entered this year and seated in the second: a direct second-year student, or a slip. Everyone else of the programme goes on the year of entry.
    await student("direct", "moves", "ZZ Gap Direct", 2026, 2);
    for (const who of ["stale", "repeats", "fresher", "noseat", "two1"]) await db.programmeEnrolment.updateMany({ where: { studentMembershipId: ids[`${who}M`], schoolId: ids.college }, data: { status: "COMPLETED" } });
    expect(await yearsToConfirm(await desk())).toEqual([{ studentMembershipId: ids.directM, name: "ZZ Gap Direct", savedYear: 2, yearByEntry: 1 }]);
    await desk();
    expect(await draw(StructuresPage)).toContain(t("collegeOffice.yearConfirmLine", { name: "ZZ Gap Direct", saved: 2, entry: 1 }));
    const first = await raiseDemandsAction(FORM_IDLE, form({ back: "/accounts/structures" }));
    expect(first.message).toBe(t("collegeOffice.demandsRaised", { assigned: 0, unchanged: 2, missing: 0, refused: 0, waiting: 1 }));
    const ticked = await raiseDemandsAction(FORM_IDLE, form({ back: "/accounts/structures", yearConfirmedFor: [ids.directM!] }));
    expect(ticked.message).toBe(t("collegeOffice.demandsRaised", { assigned: 1, unchanged: 2, missing: 0, refused: 0, waiting: 0 }));
    expect(await yearsToConfirm(await desk())).toEqual([]);
    // Money paid, then the seat put right: the fee module refuses the move, and the page now says so.
    await recordCounterPayment(await desk(), { studentMembershipId: ids.directM!, amountPaise: R(5_000), method: "CASH" });
    await db.studentProgramme.update({ where: { studentMembershipId: ids.directM! }, data: { yearOfStudy: 1, semester: 1 } });
    await desk();
    const refused = await raiseDemandsAction(FORM_IDLE, form({ back: "/accounts/structures" }));
    expect(refused.message).toBe(t("collegeOffice.demandsRaised", { assigned: 0, unchanged: 2, missing: 0, refused: 1, waiting: 0 }));
  });
});

describe("MONEY-07 and EXTRA-M11: scholarship money counted once, and the legal name on money papers", () => {
  const sheet = async (report: "income-expense" | "finance-table" | "defaulters") => (await accountsReport(await desk(), report, t)).csv;
  const yearRow = async (key: string) => (await financeTable(ids.college!, 3)).years.find((y) => y.academicYear === key)!;

  let defaulters = "";
  let before: Awaited<ReturnType<typeof yearRow>>;
  let after: Awaited<ReturnType<typeof yearRow>>;
  beforeAll(async () => {
    await structure("aided", 1, ids.y26!, "2026-07-15", 50_000);
    await student("aid", "aided", LEGAL, 2026, 1, { preferredName: "Sid" });
    await raiseDemands(await desk(), { programmeId: ids.aided! });
    defaulters = await sheet("defaulters");
    before = await yearRow("2026-27");
    await recordCounterPayment(await desk(), { studentMembershipId: ids.aidM!, amountPaise: R(10_000), method: "CASH" });
    const claim = await createClaim(await desk(), { studentMembershipId: ids.aidM!, scheme: "OTHER", expectedPaise: R(40_000) });
    await updateClaim(await desk(), claim.id, { action: "SANCTION", amountPaise: R(40_000), on: "2026-11-02" });
    await updateClaim(await desk(), claim.id, { action: "DISBURSE", amountPaise: R(40_000), on: "2026-11-10", reference: "ZZSTATE40" });
    after = await yearRow("2026-27");
  });

  it("MONEY-07: a fee of Rs 50,000, Rs 10,000 from the family and Rs 40,000 from the State: the two lines add up to the Rs 50,000 received", async () => {
    const lines = { families: after.feesCollectedPaise - before.feesCollectedPaise, scholarships: after.scholarshipsDisbursedPaise - before.scholarshipsDisbursedPaise };
    expect(lines.families + lines.scholarships).toBe(R(50_000));
    expect(lines).toEqual({ families: R(10_000), scholarships: R(40_000) });
    // The sheet the auditor copies says whose money each line is.
    const csv = await sheet("income-expense");
    expect(csv).toContain(`${t("collegeOffice.sheetFromFamilies")},${(after.feesCollectedPaise / 100).toFixed(2)}`);
    expect(csv).toContain(`${t("collegeOffice.sheetScholarships")},40000.00`);
    expect((await sheet("finance-table")).split("\n")[0]).toContain(t("collegeOffice.sheetFromFamilies"));
  });

  it("EXTRA-M11: the receipts carry the legal name, whatever the student is called", async () => {
    const snapshots = await db.feeReceipt.findMany({ where: { schoolId: ids.college, payment: { studentMembershipId: ids.aidM } }, select: { snapshotJson: true } });
    expect(snapshots.map((s) => (JSON.parse(s.snapshotJson) as { pupil: { name: string } }).pupil.name)).toEqual([LEGAL, LEGAL]);
  });

  it("EXTRA-M11: …and so does the reconciliation sheet for the State", async () => {
    const recon = (await reconciliationSheet(await desk(), "OTHER", "2026-27", t)).csv;
    expect(recon).toContain(`1,${LEGAL},`);
  });

  it("EXTRA-M11: …and the defaulters' sheet for the auditor", () => {
    expect(defaulters).toContain(`${LEGAL},50000.00`);
  });

  it("last year's claim paid this year is on this year's line, by the day it came, and money held for the student is counted once", async () => {
    await db.feeDemand.create({ data: { schoolId: ids.college!, studentMembershipId: ids.aidM!, academicYearId: ids.y25!, label: "ZZ Last year", dueDate: new Date("2025-07-15T00:00:00Z"), grossPaise: R(6_000), netPaise: R(6_000), linesJson: JSON.stringify([{ headId: ids.tuition, code: "TUI", name: "ZZ Tuition", grossPaise: R(6_000), concessionPaise: 0 }]) } });
    const then = { last: await yearRow("2025-26"), now: await yearRow("2026-27") };
    const claim = await createClaim(await desk(), { studentMembershipId: ids.aidM!, scheme: "OTHER", academicYear: "2025-26", expectedPaise: R(9_000) });
    await db.scholarshipClaim.update({ where: { id: claim.id }, data: { status: "SANCTIONED", sanctionedPaise: R(9_000), sanctionedAt: new Date("2026-05-02T00:00:00Z") } });
    // Rs 6,000 finds the open term; Rs 3,000 is held for the student (scholarships.ts, TA-080).
    await updateClaim(await desk(), claim.id, { action: "DISBURSE", amountPaise: R(9_000), on: "2026-08-10", reference: "ZZSTATE09" });
    const since = { last: await yearRow("2025-26"), now: await yearRow("2026-27") };
    expect(since.last.scholarshipsDisbursedPaise - then.last.scholarshipsDisbursedPaise).toBe(0);
    expect(since.now.scholarshipsDisbursedPaise - then.now.scholarshipsDisbursedPaise).toBe(R(9_000));
    expect(since.now.feesCollectedPaise).toBe(then.now.feesCollectedPaise);
  });

  it("EXTRA-M11: …and the day's register of collections and the list of who still owes", async () => {
    const register = (await collectionsExport(await desk(), { fromKey: "2026-01-01", toKey: "2027-01-31" })).csv;
    const owing = (await outstandingExport(await desk())).csv;
    expect(register).toContain(`,${LEGAL},`);
    expect(register).not.toContain(",Sid,");
    expect(owing).not.toContain("Sid,");
  });

  it("EXTRA-M11: a school's receipt, register and list print the legal name too (the owner's rule of 29 September 2026: papers print the legal name)", async () => {
    ids.school = (await db.school.create({ data: { name: `ZZ Gap feelines School ${STAMP}`, slug: `zz-gap-feelines-school-${STAMP}`, code: `ZZGS${STAMP}`, contactEmail: MAIL("school"), timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids.school);
    await person("admin", "ADMIN", "ZZ Gap feelines Admin", "school");
    await person("pupil", "STUDENT", LEGAL, "school", { ...ADULT, preferredName: "Sid" });
    const y = await db.academicYear.create({ data: { schoolId: ids.school, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } });
    await db.feeDemand.create({ data: { schoolId: ids.school, studentMembershipId: ids.pupilM!, academicYearId: y.id, label: "ZZ Term 1", dueDate: new Date("2026-07-15T00:00:00Z"), grossPaise: R(1_000), netPaise: R(1_000), linesJson: "[]" } });
    const paid = await recordCounterPayment(await as("admin", "ADMIN", "school"), { studentMembershipId: ids.pupilM!, amountPaise: R(1_000), method: "CASH" });
    const row = await db.feeReceipt.findUniqueOrThrow({ where: { id: paid.receiptId }, select: { snapshotJson: true } });
    expect((JSON.parse(row.snapshotJson) as { pupil: { name: string } }).pupil.name).toBe(LEGAL);
    await db.feeDemand.create({ data: { schoolId: ids.school, studentMembershipId: ids.pupilM!, academicYearId: y.id, label: "ZZ Term 2", dueDate: new Date("2026-11-15T00:00:00Z"), grossPaise: R(700), netPaise: R(700), linesJson: "[]" } });
    const office = await as("admin", "ADMIN", "school");
    expect((await collectionsExport(office, { fromKey: "2026-01-01", toKey: "2027-01-31" })).csv.split("\n")[1]).toContain(`,${LEGAL},`);
    expect((await outstandingExport(office)).csv.split("\n")[1]).toMatch(new RegExp(`^${LEGAL},`));
  });
});
