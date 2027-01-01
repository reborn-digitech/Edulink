/**
 * A CONCESSION THAT COMES AFTER A PAYMENT, AT A COLLEGE (the owner's decision of 22 December 2026, EXTRA-M01): it
 * takes what is still owed down, as a dated credit line of its own beside the lines the term was asked with. What was
 * asked, the payment and the receipt stay as they were; where it is more than was left to pay, the desk is told by how
 * much. Each case is worked out by hand in its title. A school's part-paid instalment stays as it was.
 *
 * A scratch ZZ college and a ZZ school of this suite's own, removed by id in afterAll.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { createCollegeStructure, decideConcession, grantCollegeConcession, ledgerFor, myLedger, pendingConcessions, raiseDemands, saveOfficeSettings } from "@/lib/college-fees";
import { accountsReport, financeTable } from "@/lib/accounts";
import { assignPlans, createStructure, grantConcession, publishStructure, pupilLedger, revokeConcession } from "@/lib/fees";
import { familyFees, receiptFor, recordCounterPayment, requestRefund, reversePayment } from "@/lib/fees-payments";
import { paymentCalendar, pupilFees } from "@/lib/fees-family";
import { carryForward, duesList, feeOverview, remindNow } from "@/lib/fees-reports";
import { noDuesFor } from "@/lib/no-dues";
import { createClaim, updateClaim } from "@/lib/scholarships";
import { tallyReceipts } from "@/lib/tally-export";
import { formatDateKey, todayKey } from "@/lib/dates";
import { decideConcessionAction } from "@/app/(app)/accounts/actions";
import ConcessionsPage from "@/app/(app)/accounts/concessions/page";
import ParentFeesPage from "@/app/(app)/parent/fees/page";
import StudentFeesPage from "@/app/(app)/student/fees/page";
import StudentMoneyPage from "@/app/(app)/student/money/page";
import OfficePupilPage from "@/app/(app)/admin/fees/pupils/[studentMembershipId]/page";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";

// The office's page of a pupil has forms that ask for the router; nothing here navigates.
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, back: () => undefined, prefetch: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

(globalThis as { React?: typeof React }).React = React;
const draw = async (page: Promise<React.ReactElement>) => renderToStaticMarkup(React.createElement(ToastProvider, null, await page));

// Many sign-ins and writes a case: more than the default five seconds on a busy machine.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gapcredit-${who}-${STAMP}@test.invalid`;
const R = (rupees: number) => rupees * 100;
const TODAY = todayKey("Asia/Kolkata");
const START = Number(TODAY.slice(5, 7)) >= 6 ? Number(TODAY.slice(0, 4)) : Number(TODAY.slice(0, 4)) - 1;
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];

async function as(who: string, role: string, school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: role === "PARENT" ? null : ids[school]!, role: role as never });
  const session = await getSession();
  if (!session) throw new Error(`no session for ${who} as ${role}`);
  return session;
}
const desk = () => as("accounts", "ACCOUNTS");
const principal = () => as("principal", "PRINCIPAL");

async function person(who: string, role: string, name: string, school = "college", extra: object = {}): Promise<void> {
  ids[who] = (await db.user.create({ data: { name, email: MAIL(who), prefs: "{}", ...extra }, select: { id: true } })).id;
  users.push(ids[who]!);
  if (role === "PARENT") return;
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZZGC${who}${STAMP}`.slice(0, 24) } : {}) }, select: { id: true } })).id;
}

type Terms = { label: string; dueDateKey: string; lines: [string, number][] }[];
/** A programme of its own with one structure, and one student on it with their demands raised. */
async function seat(who: string, terms: Terms, extra: object = {}): Promise<string> {
  const programmeId = (await db.programme.create({ data: { schoolId: ids.college!, departmentId: ids.dept!, code: `ZZC${who}`.toUpperCase().slice(0, 12), name: `ZZ Gap credit ${who}`, level: "UG", durationYears: 4, regulator: "UGC" }, select: { id: true } })).id;
  ids[`${who}P`] = programmeId;
  await createCollegeStructure(await desk(), { academicYearId: ids.year!, programmeId, yearOfStudy: 1, category: "OPEN", approvalRef: "ZZ/FRA/9", name: `ZZ ${who}`, terms: terms.map((x) => ({ ...x, lines: x.lines.map(([head, rupees]) => ({ headId: ids[head]!, amountPaise: R(rupees) })) })), lateFeeSlabs: [] });
  await person(who, "STUDENT", `ZZ Gap credit ${who}`, "college", { isMinor: false, birthdate: new Date("2006-01-01T00:00:00Z"), ...extra });
  await db.programmeEnrolment.create({ data: { schoolId: ids.college!, studentMembershipId: ids[`${who}M`]!, programmeId, yearOfEntry: START, category: "OPEN", quota: "CAP" } });
  await raise(who);
  return ids[`${who}M`]!;
}
const raise = async (who: string) => raiseDemands(await desk(), { academicYearId: ids.year!, programmeId: ids[`${who}P`]! });
const ONE = (tuition: number, lab = 0): Terms => [{ label: "ZZ Year fee", dueDateKey: `${START}-07-15`, lines: [["tuition", tuition], ...(lab ? ([["lab", lab]] as [string, number][]) : [])] }];
const THREE = (each: number): Terms => ["07", "09", "11"].map((m, i) => ({ label: `ZZ Term ${i + 1}`, dueDateKey: `${START}-${m}-15`, lines: [["tuition", each]] }));

const pay = async (who: string, rupees: number, demandIds?: string[]) => recordCounterPayment(await desk(), { studentMembershipId: ids[`${who}M`]!, amountPaise: R(rupees), method: "CASH", ...(demandIds ? { demandIds } : {}) });
type Ask = { headId?: string | null; kind?: "PERCENT" | "AMOUNT"; value: number };
const ask = async (who: string, a: Ask) => grantCollegeConcession(await desk(), { studentMembershipId: ids[`${who}M`]!, headId: a.headId ?? null, kind: a.kind ?? "AMOUNT", value: a.value, reason: "ZZ hardship", authority: "ZZ Governing body" });
/** Asked by the desk and approved by the principal. */
async function approved(who: string, a: Ask) {
  const c = await ask(who, a);
  if (c.approvalStatus === "APPROVED") return c;
  return { ...c, ...(await decideConcession(await principal(), c.id, { approve: true })) };
}
type Line = { headId: string; grossPaise: number; concessionPaise: number; creditOn?: string; concessionId?: string };
async function terms(who: string) {
  const rows = await db.feeDemand.findMany({ where: { studentMembershipId: ids[`${who}M`], academicYearId: ids.year }, orderBy: { dueDate: "asc" }, select: { id: true, grossPaise: true, concessionPaise: true, netPaise: true, paidPaise: true, status: true, linesJson: true } });
  return rows.map((d) => {
    const lines = JSON.parse(d.linesJson) as Line[];
    // What every term must add up to, whatever the case: its lines to its figures, and its net to asked less conceded.
    expect(lines.reduce((a, l) => a + l.grossPaise, 0)).toBe(d.grossPaise);
    expect(lines.reduce((a, l) => a + l.concessionPaise, 0)).toBe(d.concessionPaise);
    expect(d.netPaise).toBe(d.grossPaise - d.concessionPaise);
    expect(d.status).toBe(d.paidPaise >= d.netPaise ? "PAID" : d.paidPaise > 0 ? "PART" : "OPEN");
    return { ...d, lines, asked: lines.filter((l) => !l.creditOn), credits: lines.filter((l) => l.creditOn), owed: Math.max(0, d.netPaise - d.paidPaise) };
  });
}
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};

beforeAll(async () => {
  ids.college = (await db.school.create({ data: { name: `ZZ Gap credit College ${STAMP}`, slug: `zz-gap-credit-${STAMP}`, code: `ZZGC${STAMP}`, contactEmail: MAIL("office"), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, pupilFeeViewAge: 10 }, select: { id: true } })).id;
  schools.push(ids.college);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "SCHOLARSHIPS"].map((module) => ({ schoolId: ids.college!, module })) });
  await person("accounts", "ACCOUNTS", "ZZ Gap credit Accounts");
  await person("principal", "PRINCIPAL", "ZZ Gap credit Principal");
  await person("admin", "ADMIN", "ZZ Gap credit Admin");
  const year = async (start: number, isCurrent: boolean) => (await db.academicYear.create({ data: { schoolId: ids.college!, name: `${start}–${(start + 1) % 100}`, startDate: new Date(`${start}-06-01T00:00:00Z`), endDate: new Date(`${start + 1}-05-31T00:00:00Z`), isCurrent }, select: { id: true } })).id;
  ids.year = await year(START, true);
  ids.next = await year(START + 1, false);
  ids.dept = (await db.department.create({ data: { schoolId: ids.college!, code: "PHY", name: "ZZ Gap credit Physics" }, select: { id: true } })).id;
  ids.tuition = (await db.feeHead.create({ data: { schoolId: ids.college!, name: "ZZ Tuition", code: "TUI", kind: "TUITION" }, select: { id: true } })).id;
  ids.lab = (await db.feeHead.create({ data: { schoolId: ids.college!, name: "ZZ Lab", code: "LAB", kind: "OTHER" }, select: { id: true } })).id;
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

const CREDIT = (head: string, rupees: number) => ({ headId: ids[head], grossPaise: 0, concessionPaise: R(rupees), creditOn: TODAY });

describe("the owner's example: Rs 80,000 asked, Rs 10,000 paid, a concession of Rs 20,000 approved after it", () => {
  let before: Awaited<ReturnType<typeof terms>>;
  let paid: Awaited<ReturnType<typeof pay>>;
  let paymentBefore: unknown;
  let receiptBefore: unknown;
  let concessionId = "";
  const paymentRow = () => db.feePayment.findUniqueOrThrow({ where: { id: paid.paymentId }, include: { allocations: { select: { demandId: true, amountPaise: true } } } });
  const receiptRow = () => db.feeReceipt.findUniqueOrThrow({ where: { id: paid.receiptId } });

  beforeAll(async () => {
    await seat("example", ONE(80_000), { isMinor: true, birthdate: new Date("2010-01-01T00:00:00Z") });
    await person("parent", "PARENT", "ZZ Gap credit Parent");
    await db.guardianship.create({ data: { parentUserId: ids.parent!, studentMembershipId: ids.exampleM!, studentSchoolId: ids.college!, relation: "MOTHER", status: "ACTIVE" } });
    paid = await pay("example", 10_000);
    before = await terms("example");
    paymentBefore = await paymentRow();
    receiptBefore = await receiptRow();
  });

  it("the principal reads that it will be a credit, approves it, and the student owes Rs 50,000: the lines asked, the payment and the receipt as they were", async () => {
    const asked = await ask("example", { value: R(20_000) });
    concessionId = asked.id;
    const waiting = (await pendingConcessions(await principal())).items.find((c) => c.id === asked.id);
    const drawn = await draw(ConcessionsPage({ searchParams: Promise.resolve({}) }));
    const answer = await decideConcessionAction(FORM_IDLE, form({ concessionId: asked.id, approve: "1", back: "/accounts/concessions" }));
    const after = (await terms("example"))[0]!;
    expect(after.owed).toBe(R(50_000));
    expect(after).toMatchObject({ grossPaise: R(80_000), concessionPaise: R(20_000), netPaise: R(60_000), paidPaise: R(10_000), status: "PART" });
    expect(after.asked).toEqual(before[0]!.lines);
    expect(after.credits).toEqual([expect.objectContaining({ ...CREDIT("tuition", 20_000), concessionId })]);
    expect(await paymentRow()).toEqual(paymentBefore);
    expect(await receiptRow()).toEqual(receiptBefore);
    // What was said, before and after, and to the desk that asked.
    expect(waiting).toMatchObject({ onPaidTermsPaise: R(20_000), overPaidPaise: 0 });
    expect(drawn).toContain(t("collegeOffice.concessionOnPaidTerms", { amount: "₹20,000" }));
    expect(answer.message).toBe(t("collegeOffice.concessionCredited", { amount: "₹20,000", terms: "ZZ Year fee" }));
    const told = await db.notification.findFirst({ where: { userId: ids.accounts, schoolId: ids.college }, orderBy: { createdAt: "desc" }, select: { body: true } });
    expect(told?.body).toBe(answer.message);
  });

  it("every place that reads the term says Rs 50,000: the family, the student, the desk, the calendar, the dues list, the no-dues, the sheets", async () => {
    const family = (await familyFees(await as("parent", "PARENT"))).child!;
    expect(family.totals).toMatchObject({ outstandingPaise: R(50_000), paidPaise: R(10_000) });
    expect(family.demands[0]).toMatchObject({ netPaise: R(60_000), outstandingPaise: R(50_000), credits: [{ onKey: TODAY, amountPaise: R(20_000) }] });
    const line = t("fees.creditLine", { date: formatDateKey(TODAY, { day: "numeric", month: "short", year: "numeric" }, "en"), amount: "₹20,000" });
    await as("parent", "PARENT");
    expect(await draw(ParentFeesPage({ searchParams: Promise.resolve({}) }))).toContain(line);
    expect((await paymentCalendar(await as("parent", "PARENT"))).totalPaise).toBe(R(60_000));
    expect((await myLedger(await as("parent", "PARENT"))).terms[0]).toMatchObject({ demandPaise: R(60_000), netDuePaise: R(50_000), credits: [{ onKey: TODAY, amountPaise: R(20_000) }] });
    const own = await pupilFees(await as("example", "STUDENT"));
    expect(own).toMatchObject({ allowed: true, totals: { outstandingPaise: R(50_000) } });
    expect(await draw(StudentFeesPage({}))).toContain(line);
    expect(await draw(StudentMoneyPage())).toContain(line);

    const office = await as("admin", "ADMIN");
    expect((await pupilLedger(ids.college!, ids.exampleM!, { todayKey: TODAY })).totals).toEqual({ netPaise: R(60_000), paidPaise: R(10_000), outstandingPaise: R(50_000), overduePaise: R(50_000) });
    expect((await duesList(office, { q: "credit example" })).rows).toMatchObject([{ netPaise: R(60_000), paidPaise: R(10_000), outstandingPaise: R(50_000), overduePaise: R(50_000) }]);
    expect((await noDuesFor(ids.exampleM!, "LEAVING")).lines.find((l) => l.desk === "ACCOUNTS")).toMatchObject({ owedPaise: R(50_000) });
    // The only student so far, so the college's own figures are this student's.
    expect(await feeOverview(await as("admin", "ADMIN"))).toMatchObject({ totals: { demandedPaise: R(60_000), collectedPaise: R(10_000), outstandingPaise: R(50_000), overduePaise: R(50_000) } });
    expect((await financeTable(ids.college!, 3)).years.find((y) => y.academicYear.startsWith(String(START)))).toMatchObject({ feesDemandedPaise: R(60_000), feesCollectedPaise: R(10_000) });
    expect((await accountsReport(await desk(), "defaulters", t)).csv).toContain("ZZ Gap credit example,50000.00");
    await remindNow(await desk(), { studentMembershipIds: [ids.exampleM!] });
    const reminder = await db.notification.findFirst({ where: { userId: ids.parent, kind: "FEES" }, orderBy: { createdAt: "desc" }, select: { title: true, body: true } });
    expect(`${reminder?.title} ${reminder?.body}`).toContain("₹50,000");
  });

  it("the counter refuses more than the Rs 50,000, takes it, and the receipt and the Tally file add up to it", async () => {
    await expect(pay("example", 70_000)).rejects.toMatchObject({ key: "fees.refuseOverpayment" });
    const rest = await pay("example", 50_000);
    expect((await terms("example"))[0]).toMatchObject({ status: "PAID", owed: 0, paidPaise: R(60_000) });
    const snap = (await receiptFor(await desk(), rest.receiptId))!.snapshot;
    expect(snap.lines.map((l) => l.amountPaise)).toEqual([R(50_000)]);
    const tally = await tallyReceipts(await desk(), TODAY, TODAY, "CSV");
    expect({ vouchers: tally.vouchers, totalPaise: tally.totalPaise }).toEqual({ vouchers: 2, totalPaise: R(60_000) });
    expect(tally.content).not.toContain("Fees - General");
  });
});

describe("a concession larger than what is left", () => {
  it("Rs 70,000 of Rs 80,000 paid, Rs 20,000 conceded: the term asks Rs 60,000, nothing is owed, and the desk is told of Rs 10,000 more", async () => {
    await seat("over", ONE(80_000));
    const paid = await pay("over", 70_000);
    const asked = await ask("over", { value: R(20_000) });
    const said = t("collegeOffice.concessionCreditedOver", { amount: "₹20,000", terms: "ZZ Year fee", over: "₹10,000", overTerms: "ZZ Year fee" });
    expect((await pendingConcessions(await principal())).items.find((c) => c.id === asked.id)).toMatchObject({ onPaidTermsPaise: R(20_000), overPaidPaise: R(10_000) });
    expect((await decideConcessionAction(FORM_IDLE, form({ concessionId: asked.id, approve: "1", back: "/accounts/concessions" }))).message).toBe(said);
    expect((await db.notification.findFirst({ where: { userId: ids.accounts, schoolId: ids.college }, orderBy: { createdAt: "desc" }, select: { body: true } }))?.body).toBe(said);
    expect((await terms("over"))[0]).toMatchObject({ netPaise: R(60_000), paidPaise: R(70_000), status: "PAID", owed: 0 });
    expect(await db.feePayment.count({ where: { studentMembershipId: ids.overM } })).toBe(1);
    await as("admin", "ADMIN");
    expect(await draw(OfficePupilPage({ params: Promise.resolve({ studentMembershipId: ids.overM! }), searchParams: Promise.resolve({}) } as never))).toContain(t("fees.creditPaidOver", { amount: "₹10,000" }));
    // The college gives the Rs 10,000 back from its own bank and records it: the term is still paid in full.
    await requestRefund(await as("admin", "ADMIN"), { paymentId: paid.paymentId, amountPaise: R(10_000), reason: "ZZ concession" });
    expect((await terms("over"))[0]).toMatchObject({ netPaise: R(60_000), paidPaise: R(60_000), status: "PAID", owed: 0 });
  });

  it("two terms of Rs 40,000, Rs 10,000 paid on the first, Rs 50,000 a term conceded: both ask nothing, and Rs 10,000 more was paid", async () => {
    await seat("all", THREE(40_000).slice(0, 2));
    await pay("all", 10_000);
    const r = await approved("all", { value: R(50_000) });
    expect(r.creditTerms).toEqual([{ label: "ZZ Term 1", creditPaise: R(40_000), overPaise: R(10_000) }]);
    expect((await terms("all")).map((x) => [x.netPaise, x.paidPaise, x.status, x.credits.length])).toEqual([[0, R(10_000), "PAID", 1], [0, 0, "PAID", 0]]);
    expect((await ledgerFor(ids.allM!)).totals).toMatchObject({ demandPaise: 0, paidPaise: R(10_000), netDuePaise: 0 });
  });

  it("one payment of Rs 50,000 over two terms of Rs 40,000, Rs 5,000 a term conceded: the Rs 5,000 given back comes off the first, where it was too much, and Rs 25,000 is still owed on the second", async () => {
    await seat("back", THREE(40_000).slice(0, 2));
    const paid = await pay("back", 50_000);
    await approved("back", { value: R(5_000) });
    const now = async () => (await terms("back")).map((x) => [x.netPaise, x.paidPaise, x.status, x.owed]);
    expect(await now()).toEqual([[R(35_000), R(40_000), "PAID", 0], [R(35_000), R(10_000), "PART", R(25_000)]]);
    const refund = async (rupees: number) => requestRefund(await as("admin", "ADMIN"), { paymentId: paid.paymentId, amountPaise: R(rupees), reason: "ZZ concession" });
    await refund(5_000);
    expect(await now()).toEqual([[R(35_000), R(35_000), "PAID", 0], [R(35_000), R(10_000), "PART", R(25_000)]]);
    // Nothing is too much any more: a further refund opens the newest term, as every refund did.
    await refund(3_000);
    expect(await now()).toEqual([[R(35_000), R(35_000), "PAID", 0], [R(35_000), R(7_000), "PART", R(28_000)]]);
  });
});

describe("a concession on one head, and a percentage", () => {
  it("Rs 60,000 tuition and Rs 20,000 lab, Rs 10,000 paid, Rs 5,000 off the lab: one credit on the lab, and Rs 65,000 is taken Rs 52,500 to tuition and Rs 12,500 to lab", async () => {
    await seat("head", ONE(60_000, 20_000));
    await pay("head", 10_000);
    await approved("head", { headId: ids.lab, value: R(5_000) });
    const term = (await terms("head"))[0]!;
    expect(term).toMatchObject({ netPaise: R(75_000), owed: R(65_000) });
    expect(term.credits).toEqual([expect.objectContaining(CREDIT("lab", 5_000))]);
    const rest = await pay("head", 65_000);
    // By what each head still lacks after the first receipt's 7,500 and 2,500: 52,500 of 60,000 and 12,500 of 15,000.
    expect((await receiptFor(await desk(), rest.receiptId))!.snapshot.lines.map((l) => [l.code, l.amountPaise])).toEqual([["TUI", R(52_500)], ["LAB", R(12_500)]]);
  });

  it("25 % of the Rs 80,000 asked is Rs 20,000, not a quarter of the Rs 50,000 left: Rs 30,000 paid, Rs 30,000 owed", async () => {
    await seat("percent", ONE(60_000, 20_000));
    await pay("percent", 30_000);
    await approved("percent", { kind: "PERCENT", value: 2_500 });
    const term = (await terms("percent"))[0]!;
    expect(term.credits.map((l) => l.concessionPaise)).toEqual([R(15_000), R(5_000)]);
    expect(term).toMatchObject({ netPaise: R(60_000), owed: R(30_000) });
  });
});

describe("several terms of Rs 40,000: the first paid, the second in part (Rs 10,000), the third untouched", () => {
  const nets = async () => (await terms("three")).map((x) => [x.netPaise, x.paidPaise, x.status, x.credits.length]);

  it("Rs 5,000 a term: a credit on the first two, the third asked for less, Rs 60,000 owed, and Rs 5,000 more than was left on the first", async () => {
    await seat("three", THREE(40_000));
    await pay("three", 50_000);
    const r = await approved("three", { value: R(5_000) });
    expect(r.creditTerms).toEqual([{ label: "ZZ Term 1", creditPaise: R(5_000), overPaise: R(5_000) }, { label: "ZZ Term 2", creditPaise: R(5_000), overPaise: 0 }]);
    expect(await nets()).toEqual([[R(35_000), R(40_000), "PAID", 1], [R(35_000), R(10_000), "PART", 1], [R(35_000), 0, "OPEN", 0]]);
    expect((await ledgerFor(ids.threeM!)).totals.netDuePaise).toBe(R(60_000));
  });

  it("raising the demands again, twice, neither loses the credit nor takes it twice; a second concession is a line of its own", async () => {
    const once = await terms("three");
    await raise("three");
    await raise("three");
    expect(await terms("three")).toEqual(once);
    await approved("three", { value: R(1_000) });
    await raise("three");
    const now = await terms("three");
    expect(now.map((x) => x.netPaise)).toEqual([R(34_000), R(34_000), R(34_000)]);
    expect(now[1]!.credits.map((l) => l.concessionPaise)).toEqual([R(5_000), R(1_000)]);
  });

  it("taken back, a concession takes its own credit with it: Rs 30,000 is owed again on the second, and the first is as it was paid", async () => {
    for (const c of await db.feeConcession.findMany({ where: { studentMembershipId: ids.threeM }, orderBy: { createdAt: "asc" }, select: { id: true } })) await revokeConcession(await desk(), c.id);
    expect(await nets()).toEqual([[R(40_000), R(40_000), "PAID", 0], [R(40_000), R(10_000), "PART", 0], [R(40_000), 0, "OPEN", 0]]);
  });

  it("a concession the term was already asked with goes out of it when it is taken back, and one given since still counts whole", async () => {
    await seat("base", ONE(40_000));
    const first = await approved("base", { value: R(3_000) });
    await pay("base", 10_000);
    await approved("base", { value: R(4_000) });
    expect((await terms("base"))[0]).toMatchObject({ netPaise: R(33_000), owed: R(23_000) });
    await revokeConcession(await desk(), first.id);
    // The Rs 3,000 goes out of what was asked and the Rs 4,000 given since is the credit: the term gives what stands, once.
    expect((await terms("base"))[0]).toMatchObject({ netPaise: R(36_000), owed: R(26_000) });
  });

  it("a payment undone after the credit: the term asks Rs 35,000, all of it owed, before and after the demands are raised again", async () => {
    await seat("undone", ONE(40_000));
    const paid = await pay("undone", 10_000);
    await approved("undone", { value: R(5_000) });
    await reversePayment(await desk(), paid.paymentId, "ZZ bounced");
    expect((await terms("undone"))[0]).toMatchObject({ netPaise: R(35_000), owed: R(35_000), status: "OPEN" });
    await raise("undone");
    expect((await terms("undone"))[0]).toMatchObject({ netPaise: R(35_000), owed: R(35_000), status: "OPEN" });
  });
});

describe("two at once", () => {
  it("the same approval pressed twice, and by two principals at once: one credit, one line in the log, one notice", async () => {
    await person("principal2", "PRINCIPAL", "ZZ Gap credit Second principal");
    await seat("twice", ONE(80_000));
    await pay("twice", 10_000);
    const asked = await ask("twice", { value: R(20_000) });
    const notices = () => db.notification.count({ where: { userId: ids.accounts, schoolId: ids.college, titleKey: "collegeOffice.notifConcessionApproved" } });
    const before = await notices();
    const both = [await principal(), await as("principal2", "PRINCIPAL")];
    const answers = await Promise.all(both.map((p) => decideConcession(p, asked.id, { approve: true })));
    answers.push(await decideConcession(both[0]!, asked.id, { approve: true }));
    expect(answers.map((a) => a.approvalStatus)).toEqual(["APPROVED", "APPROVED", "APPROVED"]);
    expect((await terms("twice"))[0]).toMatchObject({ netPaise: R(60_000), owed: R(50_000) });
    expect(await db.auditLog.count({ where: { targetId: asked.id, action: "college.fees.concessionApprove" } })).toBe(1);
    expect(await notices()).toBe(before + 1);
  });

  it("an approval and a refusal at once: what is taken off is what was decided", async () => {
    await seat("split", ONE(80_000));
    await pay("split", 10_000);
    for (let i = 0; i < 3; i += 1) {
      const asked = await ask("split", { value: R(20_000) });
      const both = [await principal(), await as("principal2", "PRINCIPAL")];
      await Promise.all([decideConcession(both[0]!, asked.id, { approve: true }), decideConcession(both[1]!, asked.id, { approve: false })]);
      const now = await db.feeConcession.findUniqueOrThrow({ where: { id: asked.id }, select: { approvalStatus: true } });
      expect((await terms("split"))[0]!.netPaise).toBe(now.approvalStatus === "APPROVED" ? R(60_000) : R(80_000));
      if (now.approvalStatus === "APPROVED") await revokeConcession(await desk(), asked.id);
    }
  });

  it("a payment of Rs 10,000 at the moment of the approval: Rs 20,000 paid of Rs 60,000, whichever came first", async () => {
    await seat("race", ONE(80_000));
    await pay("race", 10_000);
    const asked = await ask("race", { value: R(20_000) });
    const [head, counter] = [await principal(), await desk()];
    await Promise.all([decideConcession(head, asked.id, { approve: true }), recordCounterPayment(counter, { studentMembershipId: ids.raceM!, amountPaise: R(10_000), method: "CASH" })]);
    expect((await terms("race"))[0]).toMatchObject({ netPaise: R(60_000), paidPaise: R(20_000), owed: R(40_000), status: "PART" });
  });

  it("the whole Rs 70,000 paid at the moment of the approval: taken with Rs 20,000 more told, or refused as too much with Rs 50,000 owed", async () => {
    await seat("race2", ONE(80_000));
    await pay("race2", 10_000);
    const asked = await ask("race2", { value: R(20_000) });
    const [head, counter] = [await principal(), await desk()];
    const [decided, paid] = await Promise.all([decideConcession(head, asked.id, { approve: true }), recordCounterPayment(counter, { studentMembershipId: ids.race2M!, amountPaise: R(70_000), method: "CASH" }).then(() => true, (e: { key?: string }) => e.key)]);
    const term = (await terms("race2"))[0]!;
    if (paid === true) {
      expect(term).toMatchObject({ netPaise: R(60_000), paidPaise: R(80_000), status: "PAID" });
      expect(decided.creditTerms).toEqual([{ label: "ZZ Year fee", creditPaise: R(20_000), overPaise: R(20_000) }]);
    } else {
      expect(paid).toBe("fees.refuseOverpayment");
      expect(term).toMatchObject({ netPaise: R(60_000), paidPaise: R(10_000), owed: R(50_000) });
    }
  });
});

describe("beside a scholarship, the office's limit and the next year", () => {
  it("Rs 40,000 awaited from the State on the same term: the family owes Rs 10,000 of the Rs 50,000; received, Rs 10,000 is still owed", async () => {
    await seat("aided", ONE(80_000));
    await pay("aided", 10_000);
    const claim = await createClaim(await desk(), { studentMembershipId: ids.aidedM!, scheme: "OTHER", expectedPaise: R(40_000) });
    await updateClaim(await desk(), claim.id, { action: "SANCTION", amountPaise: R(40_000), on: TODAY });
    await approved("aided", { value: R(20_000) });
    expect((await ledgerFor(ids.aidedM!)).totals).toEqual({ demandPaise: R(60_000), scholarshipReceivablePaise: R(40_000), paidPaise: R(10_000), netDuePaise: R(10_000) });
    await updateClaim(await desk(), claim.id, { action: "DISBURSE", amountPaise: R(40_000), on: TODAY, reference: `ZZC${STAMP}` });
    expect((await terms("aided"))[0]).toMatchObject({ netPaise: R(60_000), paidPaise: R(50_000), owed: R(10_000) });
    // …and a concession after both: Rs 15,000 where Rs 10,000 is left.
    expect((await approved("aided", { value: R(15_000) })).creditTerms).toEqual([{ label: "ZZ Year fee", creditPaise: R(15_000), overPaise: R(5_000) }]);
  });

  it("an office concession sent back to the principal when the limit is lowered takes its credit with it, and approved again it is there once", async () => {
    await seat("limit", ONE(80_000));
    await pay("limit", 10_000);
    const c = await ask("limit", { value: R(4_000) });
    expect(c).toMatchObject({ approvalStatus: "APPROVED", creditTerms: [{ label: "ZZ Year fee", creditPaise: R(4_000), overPaise: 0 }] });
    await saveOfficeSettings(await as("admin", "ADMIN"), { concessionLimitPaise: R(1_000) });
    await raise("limit");
    expect((await terms("limit"))[0]).toMatchObject({ netPaise: R(80_000), credits: [] });
    await decideConcession(await principal(), c.id, { approve: true });
    await raise("limit");
    expect((await terms("limit"))[0]).toMatchObject({ netPaise: R(76_000), owed: R(66_000) });
    await saveOfficeSettings(await as("admin", "ADMIN"), { concessionLimitPaise: R(5_000) });
  });

  it("a term already carried into the next year is left, and the principal is told that it is not taken off", async () => {
    await seat("carried", ONE(80_000));
    await pay("carried", 10_000);
    const asked = await ask("carried", { value: R(20_000) });
    await carryForward(await as("admin", "ADMIN"), { fromYearId: ids.year!, toYearId: ids.next! });
    await principal();
    const answer = await decideConcessionAction(FORM_IDLE, form({ concessionId: asked.id, approve: "1", back: "/accounts/concessions" }));
    expect(answer.message).toBe(t("collegeOffice.concessionNotTaken", { amount: "₹20,000", terms: "ZZ Year fee" }));
    const row = await db.feeDemand.findFirstOrThrow({ where: { studentMembershipId: ids.carriedM, academicYearId: ids.year }, select: { status: true, netPaise: true } });
    expect(row).toEqual({ status: "CARRIED", netPaise: R(80_000) });
  });
});

describe("a term paid in full beside one carried into the next year", () => {
  it("Rs 40,000 paid on the first, Rs 10,000 on the second, carried; Rs 5,000 a term conceded: the credit on the first and what is not taken off the second are both said", async () => {
    await seat("both", THREE(40_000).slice(0, 2));
    await pay("both", 50_000);
    const asked = await ask("both", { value: R(5_000) });
    await carryForward(await as("admin", "ADMIN"), { fromYearId: ids.year!, toYearId: ids.next! });
    await principal();
    const answer = await decideConcessionAction(FORM_IDLE, form({ concessionId: asked.id, approve: "1", back: "/accounts/concessions" }));
    expect(answer.message).toBe(t("collegeOffice.concessionCreditedKept", { amount: "₹5,000", terms: "ZZ Term 1", over: "₹5,000", kept: "₹5,000", keptTerms: "ZZ Term 2" }));
    const rows = await db.feeDemand.findMany({ where: { studentMembershipId: ids.bothM, academicYearId: ids.year }, orderBy: { dueDate: "asc" }, select: { status: true, netPaise: true } });
    expect(rows).toEqual([{ status: "PAID", netPaise: R(35_000) }, { status: "CARRIED", netPaise: R(40_000) }]);
  });
});

describe("a school", () => {
  it("a concession after a part payment leaves the instalment as it was, as before", async () => {
    ids.school = (await db.school.create({ data: { name: `ZZ Gap credit School ${STAMP}`, slug: `zz-gap-credit-school-${STAMP}`, code: `ZZGD${STAMP}`, contactEmail: MAIL("school"), timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids.school);
    await person("clerk", "ADMIN", "ZZ Gap credit Office", "school");
    await person("pupil", "STUDENT", "ZZ Gap credit Pupil", "school", { isMinor: true, birthdate: new Date("2012-01-01T00:00:00Z") });
    const year = (await db.academicYear.create({ data: { schoolId: ids.school, name: `${START}–${(START + 1) % 100}`, startDate: new Date(`${START}-06-01T00:00:00Z`), endDate: new Date(`${START + 1}-05-31T00:00:00Z`), isCurrent: true }, select: { id: true } })).id;
    const headId = (await db.feeHead.create({ data: { schoolId: ids.school, name: "ZZ Tuition", code: "TUI", kind: "TUITION" }, select: { id: true } })).id;
    const office = await as("clerk", "ADMIN", "school");
    const structureId = await createStructure(office, { academicYearId: year, name: "ZZ Class 8", gradeLevel: null, instalments: [{ label: "ZZ Term 1", dueDateKey: `${START}-07-15`, lines: [{ headId, amountPaise: R(8_000) }] }, { label: "ZZ Term 2", dueDateKey: `${START}-11-15`, lines: [{ headId, amountPaise: R(8_000) }] }] });
    await publishStructure(office, structureId);
    await assignPlans(office, { structureId, studentMembershipIds: [ids.pupilM!] });
    await recordCounterPayment(office, { studentMembershipId: ids.pupilM!, amountPaise: R(1_000), method: "CASH" });
    await grantConcession(office, { studentMembershipId: ids.pupilM!, headId: null, kind: "AMOUNT", value: R(2_000), reason: "ZZ sibling" });
    const ledger = await pupilLedger(ids.school, ids.pupilM!, { todayKey: TODAY });
    expect(ledger.demands.map((d) => [d.netPaise, d.paidPaise, d.lines.length, d.credits])).toEqual([[R(8_000), R(1_000), 1, undefined], [R(6_000), 0, 1, undefined]]);
  });
});
