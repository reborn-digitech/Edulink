/**
 * EXTRA-P05 of the college gap review of 22 December 2026, with the owner's decision of the same day ("Yes, from 18"):
 * a college student who is 18 by the birth date on record sees and pays their own fees from their own login, straight to
 * the college; with no birth date not yet, and told why; under 18 and at every school as before.
 *
 * The entry's Farhan, 20, at a college that never set a viewing age. ZZ schools and people of this suite's own, removed
 * by their ids. The gateway is the project's dev gateway (devbox) with test keys: no real money and no real gateway.
 */
import { randomBytes } from "node:crypto";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { ENDPOINTS } from "@/lib/api-catalog";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { familyAgenda } from "@/lib/agenda";
import { yearKeyOf } from "@/lib/college-office";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { saveGatewayAccount } from "@/lib/fees";
import { pupilFees } from "@/lib/fees-family";
import { claimUpiPayment, confirmClaim, confirmOnlineCheckout, familyPaymentStatus, markRefundFailed, receiptFor, recordCounterPayment, rejectClaim, requestRefund, startOnlineCheckout, startUpiPayment } from "@/lib/fees-payments";
import { signCheckout } from "@/lib/gateway";
import { translator } from "@/lib/i18n/dictionary";
import { ToastProvider } from "@/components/ui/toast";
import StudentFeesPage from "@/app/(app)/student/fees/page";
import StudentMoneyPage from "@/app/(app)/student/money/page";
import { GET as mineGet } from "@/app/api/v1/family/fees/mine/route";
import { POST as checkoutPost } from "@/app/api/v1/fees/family/checkout/route";
import { GET as familyGet } from "@/app/api/v1/fees/family/route";
import { POST as upiPost } from "@/app/api/v1/fees/family/upi/route";
import { GET as receiptGet } from "@/app/api/v1/fees/receipts/[receiptId]/route";

vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, back: () => undefined, prefetch: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });
(globalThis as { React?: typeof React }).React = React;
const draw = async (page: Promise<React.ReactElement>) => renderToStaticMarkup(React.createElement(ToastProvider, null, await page));

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const SECRET = `zz-gap-paying-secret-${SUFFIX}`;
const TODAY = todayKey("Asia/Kolkata");
const day = (offset: number) => new Date(`${addDaysToKey(TODAY, offset)}T00:00:00Z`);
const R = (rupees: number) => rupees * 100;
const schools: string[] = [];
const users: string[] = [];
/** The birth date of someone who turns `age` in `inDays` days on the college's calendar. */
const bornFor = (age: number, inDays = 0) => {
  const key = addDaysToKey(TODAY, inDays);
  return new Date(`${Number(key.slice(0, 4)) - age}-${key.slice(5) === "02-29" ? "03-01" : key.slice(5)}T00:00:00Z`);
};

type Place = { id: string; year: string; accounts: string };
type Student = { user: string; m: string; name: string };
let college: Place;
let school: Place;
let farhan: Student;
let farhanParent = "";

async function person(name: string, extra: object = {}): Promise<string> {
  const id = (await db.user.create({ data: { name: `ZZ Gap paying ${name}`, email: `zz-gap-paying-${users.length}-${STAMP}@test.invalid`, prefs: "{}", ...extra }, select: { id: true } })).id;
  users.push(id);
  return id;
}

async function place(tag: string, kind: string, pupilFeeViewAge: number | null): Promise<Place> {
  const id = (await db.school.create({ data: { name: `ZZ Gap paying ${tag} ${STAMP}`, slug: `zz-gap-paying-${tag}-${STAMP}`, code: `ZP${tag.slice(0, 1).toUpperCase()}${SUFFIX}`, contactEmail: `zz-gap-paying-${tag}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true, pupilFeeViewAge, feeUpiId: "zzgap@upi", feeUpiPayee: "ZZ Gap", feeBankNote: "ZZ Bank, A/c 1234" }, select: { id: true } })).id;
  schools.push(id);
  const year = (await db.academicYear.create({ data: { schoolId: id, name: `ZZ now ${STAMP}`, startDate: day(-150), endDate: day(210), isCurrent: true }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "SCHOLARSHIPS"].map((module) => ({ schoolId: id, module })) });
  const accounts = await person(`${tag} office`);
  await db.membership.create({ data: { userId: accounts, schoolId: id, role: "ADMIN", status: "ACTIVE" } });
  await saveGatewayAccount(await as(accounts, "ADMIN", id), { keyId: `rzp_test_zzpay${tag.slice(0, 1)}${SUFFIX}`, secret: SECRET, webhookSecret: `zz-gap-paying-webhook-${SUFFIX}`, mode: "TEST" });
  return { id, year, accounts };
}

async function student(at: Place, name: string, birthdate: Date | null, isMinor = false): Promise<Student> {
  const user = await person(name, { birthdate, isMinor });
  const m = (await db.membership.create({ data: { userId: user, schoolId: at.id, role: "STUDENT", status: "ACTIVE" }, select: { id: true } })).id;
  return { user, m, name: `ZZ Gap paying ${name}` };
}

async function guardian(at: Place, s: Student, money: boolean): Promise<string> {
  const user = await person(`guardian of ${s.name}`);
  const g = await db.guardianship.create({ data: { parentUserId: user, studentMembershipId: s.m, studentSchoolId: at.id, status: "ACTIVE", consentSharingAt: new Date(), consentNotificationsAt: new Date() }, select: { id: true } });
  if (money) await db.studentConsent.create({ data: { schoolId: at.id, studentMembershipId: s.m, guardianshipId: g.id, grant: "MONEY" } });
  return user;
}

const demand = async (at: Place, s: Student, label: string, rupees: number, due = 5, headId = "") =>
  (await db.feeDemand.create({ data: { schoolId: at.id, studentMembershipId: s.m, academicYearId: at.year, label, dueDate: day(due), grossPaise: R(rupees), netPaise: R(rupees), status: "OPEN", ...(headId ? { linesJson: JSON.stringify([{ headId, code: "TUI", name: "ZZ tuition", grossPaise: R(rupees), concessionPaise: 0 }]) } : {}) }, select: { id: true } })).id;

async function as(user: string, role: string, schoolId: string | null): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(user, { schoolId, role: role as never });
  const session = await getSession();
  if (!session) throw new Error(`no session as ${role}`);
  return session;
}
const self = (s: Student, at = college) => as(s.user, "STUDENT", at.id);
const parent = (user: string) => as(user, "PARENT", null);
const office = (at = college) => as(at.accounts, "ADMIN", at.id);
const notices = async (user: string) => (await db.notification.findMany({ where: { userId: user, kind: "FEES" }, orderBy: { createdAt: "asc" }, select: { titleKey: true, body: true, url: true } }));
const post = (body: unknown) => new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const orderOf = async (paymentId: string) => (await db.feePayment.findUniqueOrThrow({ where: { id: paymentId }, select: { gatewayOrderId: true } })).gatewayOrderId!;
async function payOnline(ctx: ActiveContext, s: Student, demandIds: string[], tag: string) {
  const order = await startOnlineCheckout(ctx, { studentMembershipId: s.m, demandIds });
  const paid = `pay_zzpaying${tag}${SUFFIX}`;
  return { order, done: await confirmOnlineCheckout(ctx, { paymentId: order.paymentId, gatewayPaymentId: paid, signature: signCheckout(SECRET, await orderOf(order.paymentId), paid) }) };
}

beforeAll(async () => {
  process.env.FEES_SECRET_KEY ??= randomBytes(32).toString("base64");
  delete process.env.FEES_GATEWAY_TRANSPORT;
  college = await place("college", "COLLEGE", null);
  school = await place("school", "SCHOOL", 14);
  farhan = await student(college, "Farhan", bornFor(20, -40));
  farhanParent = await guardian(college, farhan, true);
});

afterAll(async () => {
  if (users.length) await db.notification.deleteMany({ where: { userId: { in: users } } });
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("EXTRA-P05: Farhan, 20, pays his own college fees from his own login", () => {
  it("his money page sends him to a fees page that is open and takes the payment", async () => {
    await demand(college, farhan, "ZZ Odd semester", 12_000);
    await self(farhan);
    const money = await draw(StudentMoneyPage());
    expect(money).toContain(t("collegeOffice.moneyHowToPay").replaceAll("'", "&#x27;"));
    const fees = await draw(StudentFeesPage({}));
    expect(fees).not.toContain(t("fees.pupilNotAllowedOff"));
    expect(fees).not.toContain(t("fees.pupilAskGrownUp"));
    for (const words of ["ZZ Odd semester", "₹12,000", 'data-testid="fees-pay-online"', 'data-testid="fees-pay-upi"', "ZZ Bank, A/c 1234"]) expect(fees).toContain(words);
    expect(money).toContain('href="/student/fees"');
  });

  it("he pays online: the college's own order, a receipt in his legal name, and the notice goes to him as well as to his guardian", async () => {
    await db.user.update({ where: { id: farhan.user }, data: { preferredName: "Fanny" } });
    const due = await demand(college, farhan, "ZZ Even semester", 8_000);
    const { order, done } = await payOnline(await self(farhan), farhan, [due], "a");
    expect(order).toMatchObject({ amountPaise: R(8_000), keyId: `rzp_test_zzpayc${SUFFIX}`, transport: "devbox", pupilName: "Fanny" });
    expect(done.outcome).toBe("settled");
    expect(await db.feeDemand.findUniqueOrThrow({ where: { id: due }, select: { paidPaise: true, status: true } })).toEqual({ paidPaise: R(8_000), status: "PAID" });
    const url = `/fees/receipts/${done.receiptId}`;
    expect((await notices(farhan.user)).at(-1)).toMatchObject({ titleKey: "notifTitle.feeReceivedOwn", url });
    expect((await notices(farhanParent)).at(-1)).toMatchObject({ titleKey: "notifTitle.feeReceived", url });
    const me = await self(farhan);
    expect((await receiptFor(me, done.receiptId!))?.snapshot.pupil.name).toBe(farhan.name);
    expect((await receiptGet(new Request("http://localhost/api"), { params: Promise.resolve({ receiptId: done.receiptId! }) })).status).toBe(200);
    expect(await familyPaymentStatus(me, order.paymentId)).toMatchObject({ status: "PAID", receiptId: done.receiptId });
    // Another adult of the same college opens neither the receipt nor the payment.
    const other = await student(college, "Other", bornFor(21));
    const ctx = await self(other);
    expect(await receiptFor(ctx, done.receiptId!)).toBeNull();
    expect((await receiptGet(new Request("http://localhost/api"), { params: Promise.resolve({ receiptId: done.receiptId! }) })).status).toBe(404);
    await expect(familyPaymentStatus(ctx, order.paymentId)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("he reports a transfer: refused by the office he hears why, confirmed he gets the receipt", async () => {
    const s = await student(college, "transfer", bornFor(20));
    const due = await demand(college, s, "ZZ Lab fee", 3_000);
    const start = async () => startUpiPayment(await self(s), { studentMembershipId: s.m, demandIds: [due] });
    const first = await start();
    expect(first).toMatchObject({ amountPaise: R(3_000), payeeVpa: "zzgap@upi" });
    await claimUpiPayment(await self(s), { paymentId: first.paymentId, utr: `ZZ1PAY${SUFFIX}` });
    await rejectClaim(await office(), first.paymentId, "No such transfer in the bank");
    expect(await notices(s.user)).toEqual([{ titleKey: "notifTitle.feeClaimRejectedOwn", body: "No such transfer in the bank", url: "/student/fees" }]);
    const second = await start();
    await claimUpiPayment(await self(s), { paymentId: second.paymentId, utr: `ZZ2PAY${SUFFIX}` });
    const { receiptId } = await confirmClaim(await office(), second.paymentId);
    expect((await notices(s.user)).at(-1)).toMatchObject({ titleKey: "notifTitle.feeReceivedOwn", url: `/fees/receipts/${receiptId}` });
    const view = await pupilFees(await self(s));
    expect(view.pay?.payments.map((p) => p.status).sort()).toEqual(["FAILED", "PAID"]);
    expect(view.totals).toMatchObject({ outstandingPaise: 0, paidPaise: R(3_000) });
  });

  it("money that arrives with nothing due, its refund and a refund that failed are told to him too", async () => {
    const s = await student(college, "late", bornFor(19));
    const due = await demand(college, s, "ZZ Library", 1_000);
    const order = await startOnlineCheckout(await self(s), { studentMembershipId: s.m, demandIds: [due] });
    await recordCounterPayment(await office(), { studentMembershipId: s.m, amountPaise: R(1_000), method: "CASH", demandIds: [due] });
    // The counter took it, so nothing of his own was received yet: the office's receipt is not his payment.
    expect(await notices(s.user)).toEqual([]);
    const paid = `pay_zzpayingl${SUFFIX}`;
    expect((await confirmOnlineCheckout(await self(s), { paymentId: order.paymentId, gatewayPaymentId: paid, signature: signCheckout(SECRET, await orderOf(order.paymentId), paid) })).outcome).toBe("unallocated");
    const refund = await requestRefund(await office(), { paymentId: order.paymentId, amountPaise: R(1_000), reason: "Paid twice" });
    const row = await db.feeRefund.findUniqueOrThrow({ where: { id: refund.refundId }, select: { gatewayRefundId: true } });
    // The dev gateway answers "done" at once; a real one can say "failed" days after it took the request.
    await db.feeRefund.update({ where: { id: refund.refundId }, data: { status: "REQUESTED" } });
    await markRefundFailed(college.id, row.gatewayRefundId!, "bank closed");
    expect((await notices(s.user)).map((n) => [n.titleKey, n.url])).toEqual([["notifTitle.feeUnallocatedOwn", "/student/fees"], ["notifTitle.feeRefundedOwn", "/student/fees"], ["notifTitle.feeRefundFailedOwn", "/student/fees"]]);
  });

  it("what the State still owes stays out of what he is asked to pay", async () => {
    const s = await student(college, "scholar", bornFor(20));
    // The State's money goes to tuition, not to a hostel bill or a fine, so the demand says whose head it is.
    const tuition = (await db.feeHead.create({ data: { schoolId: college.id, name: "ZZ Tuition", code: "TUI", kind: "TUITION" }, select: { id: true } })).id;
    const due = await demand(college, s, "ZZ Tuition", 60_000, 5, tuition);
    await db.scholarshipClaim.create({ data: { schoolId: college.id, studentMembershipId: s.m, scheme: "GOI_POST_MATRIC_SC", academicYear: yearKeyOf(day(-150)), expectedPaise: R(40_000), sanctionedPaise: R(40_000), sanctionedAt: new Date(), status: "SANCTIONED" } });
    expect((await startOnlineCheckout(await self(s), { studentMembershipId: s.m, demandIds: [due] })).amountPaise).toBe(R(20_000));
  });
});

describe("EXTRA-P05: one payment at a time between the student and a guardian", () => {
  it("a guardian's open online payment holds the dues against the student, both ways he can pay, and his holds them against the guardian", async () => {
    const s = await student(college, "two payers", bornFor(20));
    const p = await guardian(college, s, true);
    const [a, b] = [await demand(college, s, "ZZ A", 1_000), await demand(college, s, "ZZ B", 2_000)];
    await startOnlineCheckout(await parent(p), { studentMembershipId: s.m, demandIds: [a] });
    await expect(startOnlineCheckout(await self(s), { studentMembershipId: s.m, demandIds: [a] })).rejects.toThrow("fees.refuseCheckoutInProgress");
    await expect(startUpiPayment(await self(s), { studentMembershipId: s.m, demandIds: [a, b] })).rejects.toThrow("fees.refuseCheckoutInProgress");
    const own = await startOnlineCheckout(await self(s), { studentMembershipId: s.m, demandIds: [b] });
    expect((await startOnlineCheckout(await self(s), { studentMembershipId: s.m, demandIds: [b] })).paymentId).toBe(own.paymentId);
    await expect(startUpiPayment(await parent(p), { studentMembershipId: s.m, demandIds: [b] })).rejects.toThrow("fees.refuseCheckoutInProgress");
  });

  it("a transfer the guardian reported holds them until the office answers", async () => {
    const s = await student(college, "reported", bornFor(20));
    const p = await guardian(college, s, true);
    const due = await demand(college, s, "ZZ A", 1_000);
    const claim = await startUpiPayment(await parent(p), { studentMembershipId: s.m, demandIds: [due] });
    await claimUpiPayment(await parent(p), { paymentId: claim.paymentId, utr: `ZZ3PAY${SUFFIX}` });
    await expect(startOnlineCheckout(await self(s), { studentMembershipId: s.m, demandIds: [due] })).rejects.toThrow("fees.refuseClaimWaiting");
    await rejectClaim(await office(), claim.paymentId, "Not found");
    expect((await startOnlineCheckout(await self(s), { studentMembershipId: s.m, demandIds: [due] })).amountPaise).toBe(R(1_000));
  });
});

describe("EXTRA-P05: who may, by the one rule", () => {
  it("18 is completed on the college's own day, whatever age the office set; a school is as it was", async () => {
    const { ownFees } = await import("@/lib/own-fees");
    const at = (pupilFeeViewAge: number | null, kind = "COLLEGE") => ({ kind, timezone: "Asia/Kolkata", pupilFeeViewAge });
    const born = new Date("2008-12-23T00:00:00Z");
    // 18:29 UTC on the 22nd is still the 22nd in India; a minute later it is the birthday.
    expect(ownFees(at(null), born, new Date("2026-12-22T18:29:00Z"))).toMatchObject({ see: false, pay: false, reason: "UNDER_AGE", fromAge: 18 });
    expect(ownFees(at(null), born, new Date("2026-12-22T18:31:00Z"))).toMatchObject({ see: true, pay: true, reason: null });
    expect(ownFees(at(21), born, new Date("2026-12-24T06:00:00Z"))).toMatchObject({ see: true, pay: true });
    expect(ownFees(at(16), new Date("2010-01-01T00:00:00Z"), new Date("2026-12-24T06:00:00Z"))).toMatchObject({ see: true, pay: false });
    expect(ownFees(at(16), null, new Date("2026-12-24T06:00:00Z"))).toMatchObject({ see: false, pay: false, reason: "NO_BIRTHDATE" });
    const twenty = new Date("2006-01-01T00:00:00Z");
    for (const kind of ["SCHOOL", "JUNIOR_COLLEGE"]) {
      expect(ownFees(at(null, kind), twenty)).toMatchObject({ see: false, pay: false, reason: "OFF" });
      expect(ownFees(at(14, kind), twenty)).toMatchObject({ see: true, pay: false, reason: null });
      expect(ownFees(at(14, kind), null)).toMatchObject({ see: false, pay: false, reason: "NO_BIRTHDATE", fromAge: 14 });
    }
  });

  it("with no birth date on record: not yet, and both pages and the door say why", async () => {
    // The adult mark alone (isMinor false) does not stand in for the date.
    const s = await student(college, "no date", null);
    const due = await demand(college, s, "ZZ A", 1_000);
    await self(s);
    const why = "Your date of birth is not on your college";
    expect(await draw(StudentFeesPage({}))).toContain(why);
    const money = await draw(StudentMoneyPage());
    expect(money).toContain(why);
    expect(money).not.toContain('href="/student/fees"');
    for (const door of [checkoutPost, upiPost]) {
      const answer = await door(post({ studentMembershipId: s.m, demandIds: [due] }));
      expect(answer.status).toBe(403);
      expect(JSON.stringify(await answer.json())).toContain(why);
    }
    expect(await db.feePayment.count({ where: { studentMembershipId: s.m } })).toBe(0);
  });

  it("under 18 at the college: no way to pay, and the money page does not send them to a closed page", async () => {
    const s = await student(college, "seventeen", bornFor(18, 1), true);
    const due = await demand(college, s, "ZZ A", 1_000);
    const ctx = await self(s);
    expect(await pupilFees(ctx)).toMatchObject({ allowed: false, reason: "UNDER_AGE", fromAge: 18 });
    const money = await draw(StudentMoneyPage());
    expect(money).toContain("a guardian can pay from their own login");
    expect(money).not.toContain('href="/student/fees"');
    await expect(startOnlineCheckout(ctx, { studentMembershipId: s.m, demandIds: [due] })).rejects.toThrow("fees.refuseFamily");
    expect((await checkoutPost(post({ studentMembershipId: s.m, demandIds: [due] }))).status).toBe(403);
  });

  it("a pupil of 20 at a school reads as the school set, and never pays", async () => {
    const s = await student(school, "pupil", bornFor(20));
    const due = await demand(school, s, "ZZ Term 1", 5_000);
    const ctx = await self(s, school);
    const view = await pupilFees(ctx);
    expect(view.allowed).toBe(true);
    expect(view.pay).toBeUndefined();
    const page = await draw(StudentFeesPage({}));
    expect(page).toContain(t("fees.pupilAskGrownUp"));
    expect(page).not.toContain('data-testid="fees-pay-');
    await expect(startUpiPayment(ctx, { studentMembershipId: s.m, demandIds: [due] })).rejects.toThrow("fees.refuseFamily");
    expect((await upiPost(post({ studentMembershipId: s.m, demandIds: [due] }))).status).toBe(403);
  });

  it("he pays only his own: another student's dues and the guardians' own door stay shut", async () => {
    const other = await student(college, "someone else", bornFor(20));
    const due = await demand(college, other, "ZZ A", 1_000);
    const ctx = await self(farhan);
    await expect(startOnlineCheckout(ctx, { studentMembershipId: other.m, demandIds: [due] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Another student's demand under his own name is not his either.
    await expect(startOnlineCheckout(ctx, { studentMembershipId: farhan.m, demandIds: [due] })).rejects.toThrow();
    expect((await familyGet(new Request("http://localhost/api/v1/fees/family"))).status).toBe(403);
    const mine = (await (await mineGet()).json()) as { data?: unknown };
    expect(JSON.stringify(mine)).toContain(`"studentMembershipId":"${farhan.m}"`);
    expect((await checkoutPost(post({ studentMembershipId: other.m, demandIds: [due] }))).status).toBe(404);
  });

  it("his fee is on his agenda, and the catalogue names the student at each pay door", async () => {
    await demand(college, farhan, "ZZ On the agenda", 900, 4);
    const rows = (await familyAgenda(await self(farhan))).rows;
    expect(rows.filter((r) => r.kind === "FEE").map((r) => r.title)).toContain("ZZ On the agenda");
    const doors = ENDPOINTS.filter((d) => /^\/api\/v1\/fees\/(family\/(checkout|upi|payments)|receipts\/)/.test(d.path));
    expect(doors).toHaveLength(6);
    for (const d of doors) expect(d.access, d.path).toContain("STUDENT");
  });
});
