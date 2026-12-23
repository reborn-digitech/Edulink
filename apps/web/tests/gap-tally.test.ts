/**
 * THE ACCOUNTANT'S BOOKS OF A COLLEGE, two faults of the review of 22 December 2026, each with its entry's own
 * figures: the Tally file that never showed held money coming in, nor a later reversal (EXTRA-M12), and the
 * refundable deposits counted as income, with no list of what is owed back (EXTRA-M15).
 *
 * A scratch ZZ college and a ZZ school of this suite's own, removed by id in afterAll.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { accountsOverview, accountsReport, financeTable } from "@/lib/accounts";
import { leaveCollege } from "@/lib/college-records";
import { recordCounterPayment, requestRefund, reversePayment, settleOnlinePayment } from "@/lib/fees-payments";
import { clearLine } from "@/lib/no-dues";
import { createClaim, updateClaim } from "@/lib/scholarships";
import { tallyReceipts } from "@/lib/tally-export";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const TZ = "Asia/Kolkata";
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gaptally-${who}-${STAMP}@test.invalid`;
const R = (rupees: number) => rupees * 100;
const TODAY = todayKey(TZ);
const FIRST = `${TODAY.slice(0, 7)}-01`;
const LAST_END = addDaysToKey(FIRST, -1);
const LAST_FIRST = `${LAST_END.slice(0, 7)}-01`;
const LAST_DAY = new Date(`${LAST_FIRST.slice(0, 7)}-10T06:00:00Z`);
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

async function person(who: string, role: string, school = "college"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap Tally ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("2004-01-01T00:00:00Z") }, select: { id: true } })).id;
  users.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", joinedAt: new Date("2026-06-15T00:00:00Z"), ...(role === "STUDENT" ? { studentCode: `ZZGT${who}${STAMP}`.slice(0, 24) } : {}) }, select: { id: true } })).id;
}

const line = (head: string, rupees: number) => ({ headId: ids[head]!, code: head.toUpperCase().slice(0, 3), name: `ZZ ${head}`, grossPaise: R(rupees), concessionPaise: 0 });
async function owe(who: string, lines: ReturnType<typeof line>[], opts: { year?: string; school?: string; due?: string } = {}): Promise<string> {
  const net = lines.reduce((s, l) => s + l.grossPaise, 0);
  return (await db.feeDemand.create({ data: { schoolId: ids[opts.school ?? "college"]!, studentMembershipId: ids[`${who}M`]!, academicYearId: ids[opts.year ?? "y26"]!, label: "ZZ Year fee", dueDate: new Date(`${opts.due ?? "2026-07-15"}T00:00:00Z`), grossPaise: net, netPaise: net, linesJson: JSON.stringify(lines) }, select: { id: true } })).id;
}
const pay = async (who: string, rupees: number, extra: { method?: "CASH" | "BANK"; reference?: string } = {}) => recordCounterPayment(await desk(), { studentMembershipId: ids[`${who}M`]!, amountPaise: R(rupees), method: extra.method ?? "CASH", reference: extra.reference ?? null });

type Row = { type: string; number: string; ledger: string; debit: number; credit: number; date: string };
const book = (csv: string): Row[] =>
  csv.trim().split("\r\n").slice(1).map((l) => {
    const [date, type, number, ledger, debit, credit] = l.split(",");
    return { date: date!, type: type!, number: number!, ledger: ledger!, debit: Number(debit || 0), credit: Number(credit || 0) };
  });
const net = (rows: Row[], ledger: string) => rows.filter((r) => r.ledger === ledger).reduce((s, r) => s + r.debit - r.credit, 0);
const file = async (from: string, to: string, ctx?: ActiveContext) => (await tallyReceipts(ctx ?? (await desk()), from, to, "CSV")).content;
const thisMonth = () => file(FIRST, TODAY);
const lastMonth = () => file(LAST_FIRST, LAST_END);

beforeAll(async () => {
  const school = async (key: string, kind: string) => {
    ids[key] = (await db.school.create({ data: { name: `ZZ Gap tally ${key} ${STAMP}`, slug: `zz-gap-tally-${key}-${STAMP}`, code: `ZZGT${kind.slice(0, 1)}${STAMP}`, contactEmail: MAIL(key), timezone: TZ, kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
  };
  await school("college", "COLLEGE");
  await school("school", "SCHOOL");
  await db.schoolModule.createMany({ data: ["ACADEMICS", "SCHOLARSHIPS"].map((module) => ({ schoolId: ids.college!, module })) });
  const year = async (key: string, start: number, isCurrent: boolean, of = "college") => (ids[key] = (await db.academicYear.create({ data: { schoolId: ids[of]!, name: `${start}–${(start + 1) % 100}`, startDate: new Date(`${start}-06-01T00:00:00Z`), endDate: new Date(`${start + 1}-05-31T00:00:00Z`), isCurrent }, select: { id: true } })).id);
  await year("y25", 2025, false);
  await year("y26", 2026, true);
  await year("s26", 2026, true, "school");
  const head = async (key: string, kind: string, of = "college") => (ids[key] = (await db.feeHead.create({ data: { schoolId: ids[of]!, name: `ZZ ${key}`, code: key.toUpperCase().slice(0, 6), kind }, select: { id: true } })).id);
  await head("tuition", "TUITION");
  await head("deposit", "CAUTION_DEPOSIT");
  await head("schoolfee", "TUITION", "school");
  await person("accounts", "ACCOUNTS");
  await person("admin", "ADMIN");
  await person("principal", "PRINCIPAL");
  await person("schooladmin", "ADMIN", "school");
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

describe("EXTRA-M12: the Tally file follows the bank", () => {
  let before = "";
  it("the State credits Rs 50,000, Rs 20,000 meets the tuition, Rs 30,000 is held and refunded: the bank rises by Rs 20,000", async () => {
    await person("aided", "STUDENT");
    await owe("aided", [line("tuition", 20_000)]);
    before = await lastMonth();
    const claim = await createClaim(await desk(), { studentMembershipId: ids.aidedM!, scheme: "OTHER", expectedPaise: R(50_000) });
    await db.scholarshipClaim.update({ where: { id: claim.id }, data: { status: "SANCTIONED", sanctionedPaise: R(50_000), sanctionedAt: LAST_DAY } });
    // The credit is of last month and is entered today.
    await updateClaim(await desk(), claim.id, { action: "DISBURSE", amountPaise: R(50_000), on: `${LAST_FIRST.slice(0, 7)}-10`, reference: "ZZSTATE50" });
    const held = await db.feePayment.findFirstOrThrow({ where: { studentMembershipId: ids.aidedM, status: "UNALLOCATED" }, select: { id: true, amountPaise: true } });
    expect(held.amountPaise).toBe(R(30_000));
    const whileHeld = book(await thisMonth());
    await requestRefund(await desk(), { paymentId: held.id, amountPaise: R(30_000), reason: "ZZ surplus of the scholarship" });
    const rows = book(await thisMonth());
    expect(net(rows, "Bank")).toBe(20_000);
    // Held, the money is owed to the student; refunded, nothing is, and no fee was given back.
    expect(net(whileHeld, "Bank")).toBe(50_000);
    expect(net(whileHeld, "Money held for students")).toBe(-30_000);
    expect(net(rows, "Money held for students")).toBe(0);
    expect(net(rows, "Fee refunds")).toBe(0);
    expect(rows.filter((r) => r.number === `HELD-${held.id}`).map((r) => r.type)).toEqual(["Receipt", "Receipt"]);
  });

  it("the credit is of last month but entered this month: last month's file, already with the accountant, is as it was", async () => {
    expect(await lastMonth()).toBe(before);
  });

  it("a payment of last month reversed this month: last month's file does not change, and this month's takes the entry back", async () => {
    await person("bounced", "STUDENT");
    await owe("bounced", [line("tuition", 12_000)]);
    const paid = await pay("bounced", 12_000, { method: "BANK", reference: "ZZWRONG12" });
    await db.feePayment.update({ where: { id: paid.paymentId }, data: { paidAt: LAST_DAY, createdAt: LAST_DAY } });
    await db.feeReceipt.update({ where: { id: paid.receiptId }, data: { issuedAt: LAST_DAY } });
    const given = await lastMonth();
    expect(given).toContain(paid.serial);
    const bank = net(book(await thisMonth()), "Bank");
    await reversePayment(await desk(), paid.paymentId, "ZZ another student's transfer");
    const after = await thisMonth();
    expect(await lastMonth()).toBe(given);
    expect(net(book(after), "Bank") - bank).toBe(-12_000);
    const back = book(after).filter((r) => r.number === `REVERSAL-${paid.serial}`);
    expect(back.map((r) => [r.type, r.ledger, r.debit, r.credit])).toEqual([["Payment", "Fees - ZZ tuition", 12_000, 0], ["Payment", "Bank", 0, 12_000]]);
    // Recorded again correctly, it is in the books once.
    await pay("bounced", 12_000, { method: "BANK", reference: "ZZRIGHT12" });
    expect(net(book(`${given.trimEnd()}\r\n${(await thisMonth()).split("\r\n").slice(1).join("\r\n")}`), "Fees - ZZ tuition")).toBe(-(12_000 + 20_000));
  });

  it("an online payment that arrives with nothing due is held on the day it came, not the day its order was opened", async () => {
    await person("late", "STUDENT");
    const order = `zz_order_${STAMP}`;
    const p = await db.feePayment.create({ data: { schoolId: ids.college!, studentMembershipId: ids.lateM!, amountPaise: R(7_000), method: "ONLINE", status: "INITIATED", gatewayOrderId: order, createdAt: LAST_DAY }, select: { id: true } });
    const given = await lastMonth();
    expect(await settleOnlinePayment(ids.college!, { orderId: order, gatewayPaymentId: `zz_pay_${STAMP}`, amountPaise: R(7_000) })).toMatchObject({ outcome: "unallocated" });
    expect(await lastMonth()).toBe(given);
    expect(book(await thisMonth()).filter((r) => r.number === `HELD-${p.id}`).map((r) => [r.ledger, r.debit, r.credit])).toEqual([["Bank", 7_000, 0], ["Money held for students", 0, 7_000]]);
  });

  it("a school's file is what it was: the reversed receipt left out and counted, held money not in it", async () => {
    await person("pupil", "STUDENT", "school");
    await db.feeDemand.create({ data: { schoolId: ids.school!, studentMembershipId: ids.pupilM!, academicYearId: ids.s26!, label: "ZZ Term 1", dueDate: new Date("2026-07-15T00:00:00Z"), grossPaise: R(1_000), netPaise: R(1_000), linesJson: JSON.stringify([line("schoolfee", 1_000)]) } });
    const office = await as("schooladmin", "ADMIN", "school");
    const paid = await recordCounterPayment(office, { studentMembershipId: ids.pupilM!, amountPaise: R(1_000), method: "CASH" });
    await reversePayment(office, paid.paymentId, "ZZ typed twice");
    await db.feePayment.create({ data: { schoolId: ids.school!, studentMembershipId: ids.pupilM!, amountPaise: R(500), method: "ONLINE", status: "UNALLOCATED", paidAt: new Date() } });
    expect(await tallyReceipts(office, FIRST, TODAY, "XML")).toMatchObject({ vouchers: 0, skipped: 1 });
  });

  it("the page says so to a college and names the ledger to create, and says to a school what it said before", async () => {
    const { default: TallyPage } = await import("@/app/(app)/admin/fees/tally/page");
    const drawn = async () => renderToStaticMarkup(await TallyPage());
    await desk();
    const college = await drawn();
    expect(college).toContain("Money held for students");
    expect(college).not.toContain("reversed receipts are left out");
    await as("schooladmin", "ADMIN", "school");
    const school = await drawn();
    expect(school).toContain("reversed receipts are left out");
    expect(school).not.toContain("Money held for students");
  });
});

describe("EXTRA-M15: a refundable deposit is the student's money", () => {
  const thisYear = async () => (await financeTable(ids.college!, 3)).years.find((y) => y.academicYear === "2026-27")!;
  const cell = (csv: string, label: string) => csv.split(/\r?\n/).find((l) => l.startsWith(`${label},`))?.split(",")[1];

  it("300 new students pay Rs 2,000 each: none of the Rs 6,00,000 is income, on the page, the sheet and the three-year table", async () => {
    const was = await thisYear();
    const N = 300;
    const made = await db.user.createManyAndReturn({ data: Array.from({ length: N }, (_, i) => ({ name: `ZZ Gap Tally Fresher ${i}`, email: MAIL(`fresher${i}`), prefs: "{}" })), select: { id: true } });
    users.push(...made.map((u) => u.id));
    const members = await db.membership.createManyAndReturn({ data: made.map((u) => ({ userId: u.id, schoolId: ids.college!, role: "STUDENT", status: "ACTIVE" })), select: { id: true } });
    const demands = await db.feeDemand.createManyAndReturn({ data: members.map((m) => ({ schoolId: ids.college!, studentMembershipId: m.id, academicYearId: ids.y26!, label: "ZZ Deposit", dueDate: new Date("2026-07-15T00:00:00Z"), grossPaise: R(2_000), netPaise: R(2_000), paidPaise: R(2_000), status: "PAID", linesJson: JSON.stringify([line("deposit", 2_000)]) })), select: { id: true, studentMembershipId: true } });
    const payments = await db.feePayment.createManyAndReturn({ data: members.map((m) => ({ schoolId: ids.college!, studentMembershipId: m.id, amountPaise: R(2_000), method: "CASH", status: "PAID", paidAt: new Date("2026-07-10T06:00:00Z") })), select: { id: true, studentMembershipId: true } });
    const demandOf = new Map(demands.map((d) => [d.studentMembershipId, d.id]));
    await db.feeAllocation.createMany({ data: payments.map((p) => ({ schoolId: ids.college!, paymentId: p.id, demandId: demandOf.get(p.studentMembershipId)!, amountPaise: R(2_000) })) });

    const now = await thisYear();
    expect(now.feesCollectedPaise - was.feesCollectedPaise).toBe(0);
    expect(now.feesDemandedPaise - was.feesDemandedPaise).toBe(0);
    expect(now.depositsReceivedPaise).toBe(R(600_000));
    const o = await accountsOverview(await desk());
    expect(o.incomeExpense).toMatchObject({ feesCollectedPaise: now.feesCollectedPaise, depositsReceivedPaise: R(600_000), depositsReturnedPaise: 0 });
    const sheet = (await accountsReport(await desk(), "income-expense", t)).csv;
    expect(cell(sheet, t("collegeOffice.sheetDepositsReceived"))).toBe("600000.00");
    expect(cell(sheet, t("collegeOffice.sheetFromFamilies"))).toBe((now.feesCollectedPaise / 100).toFixed(2));
    const table = (await accountsReport(await desk(), "finance-table", t)).csv.split(/\r?\n/);
    expect(table[0]).toContain(t("collegeOffice.sheetDepositsReceived"));
    expect(table[1]).toMatch(/,600000\.00,0\.00,0\.00$/); // the last column is the purchases with no head
  });

  it("a deposit inside a mixed fee is taken out of the family's money, never the State's, and the parts add up to the rupee", async () => {
    const was = await thisYear();
    await person("mixed", "STUDENT");
    const demandId = await owe("mixed", [line("tuition", 48_001), line("deposit", 2_000)]);
    await recordCounterPayment(await desk(), { studentMembershipId: ids.mixedM!, amountPaise: R(48_001), method: "BANK", reference: "ZZSTATE48", clientId: `scholarship-zz-${STAMP}`, demandIds: [demandId] });
    await pay("mixed", 700);
    await pay("mixed", 1_300);
    const now = await thisYear();
    expect({ fees: now.feesCollectedPaise - was.feesCollectedPaise, state: now.scholarshipsDisbursedPaise - was.scholarshipsDisbursedPaise, deposits: now.depositsReceivedPaise - was.depositsReceivedPaise, demanded: now.feesDemandedPaise - was.feesDemandedPaise }).toEqual({ fees: 0, state: R(48_001), deposits: R(2_000), demanded: R(48_001) });
  });

  it("a student who left in June asks in October: the list says what is due, the desk records the day and the reference, and it is on the year's sheet", async () => {
    const { depositsList, recordDepositReturn } = await import("@/lib/deposits");
    const { POST } = await import("@/app/api/v1/accounts/deposits/[studentMembershipId]/route");
    await person("leaver", "STUDENT");
    await owe("leaver", [line("deposit", 2_000)], { year: "y25", due: "2025-07-15" });
    await pay("leaver", 2_000);
    const mine = async () => (await depositsList(await desk())).items.find((r) => r.studentMembershipId === ids.leaverM)!;
    expect(await mine()).toMatchObject({ state: "HELD", amountPaise: R(2_000), year: "2025-26", leftOnKey: null });
    await expect(recordDepositReturn(await desk(), ids.leaverM!, { paidOn: TODAY, reference: "ZZEARLY" })).rejects.toMatchObject({ key: "collegeOffice.refuseDepositHeld" });
    await leaveCollege(await as("admin", "ADMIN"), ids.leaverM!, { leftOn: "2026-06-20", reason: "GRADUATED" });
    expect(await mine()).toMatchObject({ state: "UNCLAIMED", amountPaise: R(2_000), leftOnKey: "2026-06-20", returnedOnKey: null, reference: null });
    await db.membership.update({ where: { id: ids.leaverM }, data: { leftAt: new Date(`${addDaysToKey(TODAY, -90)}T06:00:00Z`) } });
    expect((await mine()).state).toBe("DUE");

    await desk();
    const post = (body: object) => POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ studentMembershipId: ids.leaverM! }) });
    expect((await post({ paidOn: "2026-02-30", reference: "ZZX" })).status).toBe(422);
    expect((await post({ paidOn: addDaysToKey(TODAY, 1), reference: "ZZX" })).status).toBe(403);
    expect((await post({ paidOn: "2026-10-12", reference: "ZZUTR2000" })).status).toBe(200);
    expect(await mine()).toMatchObject({ state: "RETURNED", amountPaise: R(2_000), returnedOnKey: "2026-10-12", reference: "ZZUTR2000" });
    // The same again changes nothing; a second clerk's other reference is told that it has gone; a correction is taken.
    expect((await post({ paidOn: "2026-10-12", reference: "ZZUTR2000" })).status).toBe(200);
    await expect(recordDepositReturn(await desk(), ids.leaverM!, { paidOn: "2026-10-14", reference: "ZZSECOND" })).rejects.toMatchObject({ key: "collegeOffice.refuseDepositReturned" });
    await recordDepositReturn(await desk(), ids.leaverM!, { paidOn: "2026-10-13", reference: "ZZUTR2000", correct: true });
    expect(await db.auditLog.count({ where: { schoolId: ids.college, action: "deposit.return", targetId: ids.leaverM } })).toBe(2);
    expect((await thisYear()).depositsReturnedPaise).toBe(R(2_000));
    const csv = (await accountsReport(await desk(), "deposits", t)).csv;
    expect(csv.split(/\r?\n/).find((l) => l.includes("ZZ Gap Tally leaver"))).toMatch(/^2025-26,ZZ Gap Tally leaver,ZZGTleaver\d*,2000\.00,Given back,2000\.00,0\.00,[\d-]+,2026-10-13,ZZUTR2000$/);
    // A desk clearing a line afterwards leaves the record alone.
    await clearLine(await desk(), ids.leaverM!, { event: "LEAVING", desk: "ACCOUNTS" });
    expect((await mine()).returnedOnKey).toBe("2026-10-13");
  });

  it("a leaver who still owed Rs 500 is due Rs 1,500; a reference typed with the leaving counts as given back, and its day can be added", async () => {
    const { depositsList, recordDepositReturn } = await import("@/lib/deposits");
    await person("owes", "STUDENT");
    await owe("owes", [line("deposit", 2_000)], { due: "2026-06-15" });
    await pay("owes", 2_000);
    await owe("owes", [line("tuition", 500)]);
    await clearLine(await desk(), ids.owesM!, { event: "LEAVING", desk: "ACCOUNTS", note: "ZZ to be kept from the deposit" });
    const left = await leaveCollege(await as("admin", "ADMIN"), ids.owesM!, { leftOn: TODAY, reason: "LEFT", cautionReturnRef: "ZZATLEAVING" });
    expect(left.cautionReturnPaise).toBe(R(1_500));
    const mine = async () => (await depositsList(await desk())).items.find((r) => r.studentMembershipId === ids.owesM)!;
    expect(await mine()).toMatchObject({ state: "RETURNED", amountPaise: R(1_500), keptPaise: R(500), returnedOnKey: null, reference: "ZZATLEAVING" });
    await recordDepositReturn(await desk(), ids.owesM!, { paidOn: TODAY, reference: "ZZATLEAVING" });
    expect(await mine()).toMatchObject({ state: "RETURNED", amountPaise: R(1_500), returnedOnKey: TODAY });
    const y = (await depositsList(await desk())).years.find((x) => x.year === "2026-27")!;
    expect(y.HELD + y.DUE + y.UNCLAIMED + y.RETURNED + y.KEPT).toBe(y.paidPaise);
  });

  it("a leaving recorded with the wrong day, undone and recorded again: the deposit given back at the first is not due a second time", async () => {
    const { depositsList } = await import("@/lib/deposits");
    const { undoDeparture } = await import("@/lib/school-record");
    await person("twice", "STUDENT");
    await owe("twice", [line("deposit", 2_000)]);
    await pay("twice", 2_000);
    await leaveCollege(await as("admin", "ADMIN"), ids.twiceM!, { leftOn: addDaysToKey(TODAY, -1), reason: "LEFT", cautionReturnRef: "ZZFIRST" });
    expect(await undoDeparture(await as("admin", "ADMIN"), ids.twiceM!)).toMatchObject({ ok: true });
    await leaveCollege(await as("admin", "ADMIN"), ids.twiceM!, { leftOn: TODAY, reason: "LEFT" });
    expect((await depositsList(await desk())).items.find((r) => r.studentMembershipId === ids.twiceM)).toMatchObject({ state: "RETURNED", amountPaise: R(2_000), reference: "ZZFIRST" });
  });

  it("the page lists what is due with the form to record it; the principal reads and cannot record", async () => {
    const { default: DepositsPage } = await import("@/app/(app)/accounts/deposits/page");
    const { depositReturnAction } = await import("@/app/(app)/accounts/actions");
    await person("waits", "STUDENT");
    await owe("waits", [line("deposit", 2_000)]);
    await pay("waits", 2_000);
    await leaveCollege(await as("admin", "ADMIN"), ids.waitsM!, { leftOn: TODAY, reason: "LEFT" });
    const draw = async (sp: object = {}) => renderToStaticMarkup(React.createElement(ToastProvider, null, await DepositsPage({ searchParams: Promise.resolve(sp) })));
    await as("principal", "PRINCIPAL");
    const read = await draw();
    expect(read).toContain("ZZ Gap Tally waits");
    expect(read).not.toContain(t("collegeOffice.depositRecord"));
    const f = new FormData();
    for (const [k, v] of Object.entries({ studentMembershipId: ids.waitsM!, paidOn: TODAY, reference: "ZZWAITS", back: "/accounts/deposits" })) f.append(k, v);
    expect((await depositReturnAction(FORM_IDLE, f)).ok).toBeFalsy();
    await desk();
    expect(await draw()).toContain(t("collegeOffice.depositRecord"));
    expect((await depositReturnAction(FORM_IDLE, f)).message).toBe(t("collegeOffice.depositRecorded", { amount: "₹2,000" }));
    expect(await draw({ state: "RETURNED", correct: ids.waitsM! })).toContain(t("collegeOffice.depositCorrectTitle"));
    expect(await draw({ state: "HELD", year: "2026-27" })).toContain(t("collegeOffice.depositsShown", { shown: 200, total: 301 }));
  });

  it("a cancelled seat's deposit goes back inside the seat's refund, so it is neither on the list nor among the deposits", async () => {
    const { depositsList } = await import("@/lib/deposits");
    const was = await thisYear();
    await person("gaveup", "STUDENT");
    await owe("gaveup", [line("deposit", 2_000)]);
    await pay("gaveup", 2_000);
    expect((await thisYear()).depositsReceivedPaise - was.depositsReceivedPaise).toBe(R(2_000));
    const dept = await db.department.create({ data: { schoolId: ids.college!, code: "PHY", name: "ZZ Gap Tally Physics" }, select: { id: true } });
    const programme = await db.programme.create({ data: { schoolId: ids.college!, departmentId: dept.id, code: "ZZGTPHY", name: "ZZ Gap Tally BSc", level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } });
    const round = await db.admissionRound.create({ data: { schoolId: ids.college!, programmeId: programme.id, intakeYear: 2026, kind: "CAP_1", name: "ZZ Gap Tally CAP 1", opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date("2026-08-01T00:00:00Z") }, select: { id: true } });
    await db.collegeApplication.create({ data: { schoolId: ids.college!, roundId: round.id, programmeId: programme.id, number: 1, applicantName: "ZZ Gap Tally gaveup", category: "OPEN", quota: "CAP", status: "REFUNDED", admittedMembershipId: ids.gaveupM! } });
    expect((await depositsList(await desk())).items.some((r) => r.studentMembershipId === ids.gaveupM)).toBe(false);
    expect((await thisYear()).depositsReceivedPaise - was.depositsReceivedPaise).toBe(0);
  });
});
