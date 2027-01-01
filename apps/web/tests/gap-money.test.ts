/**
 * MONEY OF A COLLEGE, the second wave: what is collected for the university kept apart from the college's income and
 * followed to payment (EXTRA-M16), a fee held to the amount the authority's order allows (MONEY-16), the audited
 * accounts of each April to March by head, offered to the quality cell (MONEY-04), and the yearly fee proposal to the
 * State's authority (MONEY-11).
 *
 * A scratch ZZ college and a ZZ school of this suite's own, removed by id in afterAll. The clock stands on 10 October
 * 2026, so every day here is a day of the college's year 2026-27.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { accountsOverview, accountsReport, financeTable } from "@/lib/accounts";
import { createCollegeStructure, listCollegeStructures, raiseDemands } from "@/lib/college-fees";
import { allowAboveOrder, feesAboveWaiting, saveFeeOrder } from "@/lib/fee-approval";
import { listHeads, publishStructure, saveHead, updateStructure } from "@/lib/fees";
import { recordCounterPayment } from "@/lib/fees-payments";
import { carryForward } from "@/lib/fees-reports";
import { noteRemittance, universityDues, voidRemittance } from "@/lib/university-dues";
import { createClaim, updateClaim } from "@/lib/scholarships";
import { ACCOUNT_HEADS, deadlineApplies, feeProposalSchema, REGULATOR_DEADLINES, type AccountHead, type FeeProposalSave, type YearAccountSave } from "@edulink/contracts";
import { saveYearAccount, yearAccount, yearHeadsSheet } from "@/lib/year-accounts";
import { feeProposal, saveFeeProposal } from "@/lib/fee-proposal";
import { remindRegulatorDeadlines } from "@/lib/operator-college";
import { predictorFor } from "@/lib/iqac";
import { readEntered } from "@/lib/iqac-facts/entered";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (real) => ({ ...(await real<typeof import("next/navigation")>()), useRouter: () => ({ refresh: () => undefined, push: () => undefined }) }));
(globalThis as { React?: typeof React }).React = React;

// The papers these cases attach go into a folder of their own, removed at the end.
const STORE = mkdtempSync(join(tmpdir(), "zz-gapmoney-"));
const REAL_STORE = process.env.STORAGE_DIR;
process.env.STORAGE_DIR = STORE;

const db = new PrismaClient();
const t = translator("en");
const TZ = "Asia/Kolkata";
const STAMP = process.hrtime.bigint().toString(36);
const NOW = new Date("2026-10-10T06:00:00Z");
const TODAY = "2026-10-10";
const MAIL = (who: string) => `zz-gapmoney-${who}-${STAMP}@test.invalid`;
const R = (rupees: number) => rupees * 100;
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
const principal = () => as("principal", "PRINCIPAL");
const admin = () => as("admin", "ADMIN");

async function person(who: string, role: string, school = "college"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap Money ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("2004-01-01T00:00:00Z") }, select: { id: true } })).id;
  users.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", joinedAt: new Date("2026-06-15T00:00:00Z"), ...(role === "STUDENT" ? { studentCode: `ZZGM${who}${STAMP}`.slice(0, 24) } : {}) }, select: { id: true } })).id;
}
const line = (head: string, rupees: number, concession = 0) => ({ headId: ids[head]!, code: head.toUpperCase().slice(0, 3), name: `ZZ ${head}`, grossPaise: R(rupees), concessionPaise: R(concession) });
async function owe(who: string, lines: ReturnType<typeof line>[], year = "y26"): Promise<string> {
  const gross = lines.reduce((s, l) => s + l.grossPaise, 0);
  const concessionPaise = lines.reduce((s, l) => s + l.concessionPaise, 0);
  return (await db.feeDemand.create({ data: { schoolId: ids.college!, studentMembershipId: ids[`${who}M`]!, academicYearId: ids[year]!, label: "ZZ Year fee", dueDate: new Date("2026-07-15T00:00:00Z"), grossPaise: gross, concessionPaise, netPaise: gross - concessionPaise, linesJson: JSON.stringify(lines) }, select: { id: true } })).id;
}
const pay = async (who: string, rupees: number) => recordCounterPayment(await desk(), { studentMembershipId: ids[`${who}M`]!, amountPaise: R(rupees), method: "CASH", reference: null });
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};
const post = (body: unknown) => new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const draw = async (page: Promise<React.ReactElement> | React.ReactElement) => {
  const { prelude } = await prerenderToNodeStream(React.createElement(ToastProvider, null, await page));
  let html = "";
  for await (const part of prelude) html += part.toString();
  return html.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("<!-- -->", "");
};
const headRow = async (key: string, year = "y26") => (await universityDues(await desk(), ids[year]!)).heads.find((h) => h.headId === ids[key])!;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  const school = async (key: string, kind: string) => {
    ids[key] = (await db.school.create({ data: { name: `ZZ Gap money ${key} ${STAMP}`, slug: `zz-gap-money-${key}-${STAMP}`, code: `ZZGM${key.slice(0, 2).toUpperCase()}${STAMP}`, contactEmail: MAIL(key), timezone: TZ, kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
  };
  await school("college", "COLLEGE");
  await school("other", "COLLEGE");
  await school("school", "SCHOOL");
  await db.schoolModule.createMany({ data: ["ACADEMICS", "SCHOLARSHIPS"].map((module) => ({ schoolId: ids.college!, module })) });
  const year = async (key: string, start: number, isCurrent: boolean, of = "college") => (ids[key] = (await db.academicYear.create({ data: { schoolId: ids[of]!, name: `${start}–${(start + 1) % 100}`, startDate: new Date(`${start}-06-01T00:00:00Z`), endDate: new Date(`${start + 1}-05-31T00:00:00Z`), isCurrent }, select: { id: true } })).id);
  await year("y25", 2025, false);
  await year("y26", 2026, true);
  await year("o26", 2026, true, "other");
  await year("s26", 2026, true, "school");
  const head = async (key: string, kind: string, of = "college") => (ids[key] = (await db.feeHead.create({ data: { schoolId: ids[of]!, name: `ZZ ${key}`, code: key.toUpperCase().slice(0, 6), kind }, select: { id: true } })).id);
  await head("tuition", "TUITION");
  await head("develop", "DEVELOPMENT");
  await head("hostel", "HOSTEL");
  await head("deposit", "CAUTION_DEPOSIT");
  await head("unishare", "OTHER");
  await head("uniexam", "OTHER");
  await head("schoolfee", "TUITION", "school");
  const dept = (await db.department.create({ data: { schoolId: ids.college!, name: "ZZ Computing", code: "ZZC" }, select: { id: true } })).id;
  for (const code of ["A", "B", "C", "D", "E"]) ids[`p${code}`] = (await db.programme.create({ data: { schoolId: ids.college!, departmentId: dept, code: `ZZ${code}`, name: `ZZ Programme ${code}`, level: "UG", durationYears: 4, regulator: "AICTE" }, select: { id: true } })).id;
  await person("accounts", "ACCOUNTS");
  await person("admin", "ADMIN");
  await person("principal", "PRINCIPAL");
  await person("teacher", "FACULTY");
  await person("schooladmin", "ADMIN", "school");
  await person("otheradmin", "ADMIN", "other");
});

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
  if (REAL_STORE === undefined) delete process.env.STORAGE_DIR;
  else process.env.STORAGE_DIR = REAL_STORE;
  rmSync(STORE, { recursive: true, force: true });
});

describe("EXTRA-M16: money collected for the university", () => {
  it("with no head marked the page says so and sends the desk to the fee heads", async () => {
    const { default: Page } = await import("@/app/(app)/accounts/university/page");
    await desk();
    const html = await draw(Page({ searchParams: Promise.resolve({}) }));
    expect(html).toContain(t("collegeOffice.universityNone"));
    expect(html).toContain('href="/admin/fees/heads"');
  });

  it("the entry's own figures: Rs 20,000 share, Rs 3,000 examinations and Rs 500 innovation leave the college's income when the head is marked", async () => {
    await person("asha", "STUDENT");
    await person("binu", "STUDENT");
    await owe("asha", [line("tuition", 76_500), line("unishare", 20_500), line("uniexam", 3_000)]);
    await owe("binu", [line("tuition", 76_500), line("unishare", 20_500), line("uniexam", 3_000)]);
    await pay("asha", 100_000);
    await pay("binu", 50_000);
    expect((await accountsOverview(await desk())).incomeExpense.feesCollectedPaise).toBe(R(150_000));
    for (const key of ["unishare", "uniexam"]) await saveHead(await desk(), { id: ids[key]!, name: `ZZ ${key}`, code: key.toUpperCase().slice(0, 8), kind: "UNIVERSITY" });
    const o = await accountsOverview(await desk());
    // Asha paid all of it (23,500), Binu half of his fee and so half of it (11,750).
    expect(o.incomeExpense).toMatchObject({ feesCollectedPaise: R(150_000 - 35_250), scholarshipsDisbursedPaise: 0, universityCollectedPaise: R(35_250), universityPaidOnPaise: 0 });
    expect(o.universityInFees).toEqual({ demandedPaise: R(47_000), collectedPaise: R(35_250) });
    // What was demanded and collected by term is the whole demand, as before.
    expect(o.collection[0]).toMatchObject({ demandPaise: R(200_000), collectedPaise: R(150_000) });
    expect((await financeTable(ids.college!)).years.find((y) => y.academicYear === "2026-27")).toMatchObject({ feesDemandedPaise: R(153_000), feesCollectedPaise: R(114_750), universityCollectedPaise: R(35_250) });
    expect(await headRow("unishare")).toMatchObject({ askedPaise: R(41_000), students: 2, studentsPaid: 1, collectedPaise: R(30_750), paidOnPaise: 0, leftPaise: R(30_750), aheadPaise: 0 });
  });

  it("a payment is noted with its day and reference, counted once however often it is pressed, and is no spending", async () => {
    const input = { academicYearId: ids.y26!, headId: ids.unishare!, amountPaise: R(20_500), students: 1, paidOn: TODAY, reference: "ZZNEFT77", note: "List 4" };
    const ctx = await desk();
    const two = await Promise.all([noteRemittance(ctx, input), noteRemittance(ctx, input)]);
    expect(two[0].id).toBe(two[1].id);
    expect(await headRow("unishare")).toMatchObject({ paidOnPaise: R(20_500), leftPaise: R(10_250) });
    const ie = (await accountsOverview(await desk())).incomeExpense;
    expect(ie).toMatchObject({ universityPaidOnPaise: R(20_500), purchasesPaise: 0, feesCollectedPaise: R(114_750) });
    await expect(noteRemittance(await desk(), { ...input, amountPaise: R(9) })).rejects.toMatchObject({ key: "collegeOffice.refuseUniversityNoted" });
    await expect(noteRemittance(await desk(), { ...input, reference: "ZZ2", paidOn: "2026-10-11" })).rejects.toMatchObject({ key: "collegeOffice.refuseUniversityPaidOn" });
    await expect(noteRemittance(await desk(), { ...input, reference: "ZZ2", headId: ids.tuition! })).rejects.toMatchObject({ key: "collegeOffice.refuseUniversityHead" });
    await expect(saveHead(await desk(), { id: ids.unishare!, name: "ZZ unishare", code: "UNISHARE", kind: "OTHER" })).rejects.toMatchObject({ key: "collegeOffice.refuseHeadHasRemittances" });
  });

  it("one typed wrongly is taken back with the reason, once; the right one is noted, and more than was collected is said", async () => {
    const wrong = (await universityDues(await desk())).notes.find((n) => n.reference === "ZZNEFT77")!;
    const ctx = await desk();
    const pressed = await Promise.allSettled([voidRemittance(ctx, wrong.id, { reason: "ZZ typed twice" }), voidRemittance(ctx, wrong.id, { reason: "ZZ typed twice" })]);
    expect(pressed.filter((p) => p.status === "fulfilled")).toHaveLength(1);
    expect(await headRow("unishare")).toMatchObject({ paidOnPaise: 0, leftPaise: R(30_750) });
    await noteRemittance(await desk(), { academicYearId: ids.y26!, headId: ids.unishare!, amountPaise: R(41_000), paidOn: TODAY, reference: "ZZNEFT77" });
    expect(await headRow("unishare")).toMatchObject({ paidOnPaise: R(41_000), leftPaise: 0, aheadPaise: R(10_250) });
    expect((await universityDues(await desk())).notes.map((n) => [n.reference, n.voided, n.voidReason])).toEqual(expect.arrayContaining([["ZZNEFT77", true, "ZZ typed twice"], ["ZZNEFT77", false, null]]));
  });

  it("the page: the desk notes and takes back, a refusal keeps what was typed; the principal and the college office read", async () => {
    const { default: Page } = await import("@/app/(app)/accounts/university/page");
    const { universityPaymentAction, universityVoidAction } = await import("@/app/(app)/accounts/actions");
    const page = (sp: object = {}) => draw(Page({ searchParams: Promise.resolve(sp) }));
    await desk();
    const html = await page();
    expect(html).toContain(t("collegeOffice.universityStudents", { n: 2, paid: 1 }));
    expect(html).toContain(t("collegeOffice.universityAhead", { amount: "₹10,250" }));
    expect(html).toContain(t("collegeOffice.universityVoided", { reason: "ZZ typed twice" }));
    expect(html).toContain(t("collegeOffice.universityNoteSave"));
    const typed = { back: "/accounts/university", academicYearId: ids.y26!, headId: ids.uniexam!, amount: "3,000", students: "1", paidOn: "2026-10-12", reference: "ZZEXAM1", note: "" };
    const refused = await universityPaymentAction(FORM_IDLE, form(typed));
    expect(refused).toMatchObject({ ok: false, field: "paidOn", values: { amount: "3,000", reference: "ZZEXAM1" } });
    expect(await universityPaymentAction(FORM_IDLE, form({ ...typed, amount: "" }))).toMatchObject({ ok: false, field: "amount" });
    expect(await universityPaymentAction(FORM_IDLE, form({ ...typed, paidOn: TODAY }))).toMatchObject({ ok: true, message: t("collegeOffice.universityNoteSaved") });
    const note = (await universityDues(await desk())).notes.find((n) => n.reference === "ZZEXAM1")!;
    expect(await page({ undo: note.id })).toContain(t("collegeOffice.universityVoidTitle"));
    for (const who of [principal, admin]) {
      await who();
      const read = await page();
      expect(read).toContain("ZZEXAM1");
      expect(read).not.toContain(t("collegeOffice.universityNoteSave"));
      expect((await universityVoidAction(FORM_IDLE, form({ back: "/accounts/university", remittanceId: note.id, reason: "ZZ no" }))).ok).toBeFalsy();
    }
  });

  it("the college office notes it where nobody holds the accounts desk, and a person who left the desk is nobody", async () => {
    const input = { academicYearId: ids.y26!, headId: ids.uniexam!, amountPaise: R(10), paidOn: TODAY, reference: "ZZALONE" };
    await expect(noteRemittance(await admin(), input)).rejects.toMatchObject({ key: "collegeOffice.refuseUniversityAccounts" });
    await db.membership.update({ where: { id: ids.accountsM! }, data: { leftAt: NOW } });
    try {
      const { id } = await noteRemittance(await admin(), input);
      await voidRemittance(await admin(), id, { reason: "ZZ only a trial" });
    } finally {
      await db.membership.update({ where: { id: ids.accountsM! }, data: { leftAt: null } });
    }
  });

  it("who may not: a teacher, another college, a school", async () => {
    const { GET, POST } = await import("@/app/api/v1/accounts/university-dues/route");
    await as("teacher", "FACULTY");
    expect((await GET(new Request("http://localhost/api"))).status).toBe(403);
    await as("schooladmin", "ADMIN", "school");
    expect((await GET(new Request("http://localhost/api"))).status).toBe(403);
    const mine = (await universityDues(await desk())).notes.find((n) => !n.voided)!;
    const other = await as("otheradmin", "ADMIN", "other");
    expect(await universityDues(other)).toMatchObject({ heads: [], notes: [] });
    await expect(voidRemittance(other, mine.id, { reason: "ZZ not mine" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(universityDues(other, ids.y26!)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(noteRemittance(other, { academicYearId: ids.o26!, headId: ids.unishare!, amountPaise: 100, paidOn: TODAY, reference: "ZZX" })).rejects.toMatchObject({ key: "collegeOffice.refuseUniversityHead" });
    await desk();
    const body = await (await GET(new Request("http://localhost/api"))).json();
    expect(body.heads.map((h: { name: string }) => h.name)).toEqual(["ZZ uniexam", "ZZ unishare"]);
    expect((await POST(post({}))).status).toBe(422);
  });

  it("a balance carried into the next year stays the university's, for the year it was asked in", async () => {
    await person("chand", "STUDENT");
    await owe("chand", [line("tuition", 9_000), line("unishare", 1_000)], "y25");
    await pay("chand", 5_000);
    const before = (await accountsOverview(await desk())).incomeExpense;
    await carryForward(await desk(), { fromYearId: ids.y25!, toYearId: ids.y26! });
    expect(await headRow("unishare", "y25")).toMatchObject({ askedPaise: R(1_000), collectedPaise: R(500), students: 1, studentsPaid: 0 });
    await pay("chand", 5_000);
    expect(await headRow("unishare", "y25")).toMatchObject({ askedPaise: R(1_000), collectedPaise: R(1_000), students: 1, studentsPaid: 1 });
    expect(await headRow("unishare", "y26")).toMatchObject({ askedPaise: R(41_000), collectedPaise: R(30_750) });
    const after = (await accountsOverview(await desk())).incomeExpense;
    expect([after.feesCollectedPaise - before.feesCollectedPaise, after.universityCollectedPaise - before.universityCollectedPaise]).toEqual([R(4_500), R(500)]);
  });

  it("a scholarship that paid the whole term: the university's part is taken out of the scholarship, and a deposit out of the family's first", async () => {
    await person("devi", "STUDENT");
    await owe("devi", [line("tuition", 8_000), line("uniexam", 1_000), line("deposit", 1_000)]);
    const before = (await accountsOverview(await desk())).incomeExpense;
    await pay("devi", 1_500);
    const claim = await createClaim(await desk(), { studentMembershipId: ids.deviM!, scheme: "OTHER", expectedPaise: R(8_500) });
    await db.scholarshipClaim.update({ where: { id: claim.id }, data: { status: "SANCTIONED", sanctionedPaise: R(8_500), sanctionedAt: NOW } });
    await updateClaim(await desk(), claim.id, { action: "DISBURSE", amountPaise: R(8_500), on: TODAY, reference: "ZZSTATE" });
    const after = (await accountsOverview(await desk())).incomeExpense;
    // The family's 1,500 is the deposit's 1,000 and 500 for the university; the other 500 came out of the scholarship.
    expect(after.depositsReceivedPaise - before.depositsReceivedPaise).toBe(R(1_000));
    expect(after.universityCollectedPaise - before.universityCollectedPaise).toBe(R(1_000));
    expect(after.feesCollectedPaise - before.feesCollectedPaise).toBe(0);
    expect(after.scholarshipsDisbursedPaise - before.scholarshipsDisbursedPaise).toBe(R(8_000));
  });

  it("the sheets carry the two lines, and a cancelled fee is counted nowhere", async () => {
    await person("esha", "STUDENT");
    const demand = await owe("esha", [line("unishare", 7_000)]);
    const with1 = await headRow("unishare");
    await db.feeDemand.update({ where: { id: demand }, data: { status: "CANCELLED" } });
    const without = await headRow("unishare");
    expect([with1.askedPaise - without.askedPaise, with1.students - without.students]).toEqual([R(7_000), 1]);
    const sheet = await accountsReport(await desk(), "income-expense", t);
    const ie = (await accountsOverview(await desk())).incomeExpense;
    expect(sheet.csv).toContain(`${t("collegeOffice.sheetUniversityCollected")},${(ie.universityCollectedPaise / 100).toFixed(2)}`);
    expect((await accountsReport(await desk(), "finance-table", t)).csv.split("\r\n")[0]).toContain(t("collegeOffice.sheetUniversityPaidOn"));
  });

  it("the public disclosure's totals say that the university's money is left out of them", async () => {
    const { disclosureDocument } = await import("@/lib/iqac-filings");
    vi.setSystemTime(new Date("2027-06-10T06:00:00Z"));
    const { document } = await disclosureDocument(ids.college!, 2026, new Date(), "TODAY", { finance: true }).finally(() => vi.setSystemTime(NOW));
    const said = document.sections.find((s) => s.heading.startsWith("Finance"))!;
    expect(said.table!.rows[0]![0]).toBe("2026-27");
    expect(said.paragraphs).toContain("Money collected for the university is not the institution's own and is left out too.");
  });

  it("a phone that does not know the kind reads OTHER with the mark, and sending it back changes nothing; a school has no such kind", async () => {
    const { GET, POST } = await import("@/app/api/v1/fees/heads/route");
    await desk();
    const { heads } = await (await GET()).json();
    expect(heads.find((h: { id: string }) => h.id === ids.uniexam)).toMatchObject({ kind: "OTHER", forUniversity: true });
    expect((await POST(post({ id: ids.uniexam, name: "ZZ uniexam new", code: "UNIEXAM", kind: "OTHER" }))).status).toBe(200);
    expect((await listHeads(ids.college!)).find((h) => h.id === ids.uniexam)).toMatchObject({ name: "ZZ uniexam new", kind: "UNIVERSITY" });
    await as("schooladmin", "ADMIN", "school");
    expect((await POST(post({ name: "ZZ board fee", code: "BRD", forUniversity: true }))).status).toBe(403);
    const { default: HeadsPage } = await import("@/app/(app)/admin/fees/heads/page");
    const { HeadList } = await import("@/app/(app)/admin/fees/heads/head-list");
    const offered = async () => {
      const find = (node: unknown): { college?: boolean } | null => {
        const el = node as { type?: unknown; props?: { children?: unknown } } | null;
        if (!el || typeof el !== "object") return null;
        if (el.type === HeadList) return el.props as { college?: boolean };
        return [el.props?.children].flat(3).map(find).find(Boolean) ?? null;
      };
      return find(await HeadsPage())!.college;
    };
    expect(await offered()).toBe(false);
    await desk();
    expect(await offered()).toBe(true);
    await as("schooladmin", "ADMIN", "school");
    expect((await (await GET()).json()).heads).toMatchObject([{ kind: "TUITION" }]);
  });
});

describe("MONEY-16: a fee held to the approved amount", () => {
  const terms = (tuition: number, more: { develop?: number; hostel?: number } = {}) => [
    { label: "Odd", dueDateKey: "2026-07-15", lines: [{ headId: ids.tuition!, amountPaise: R(tuition) / 2 }, ...(more.hostel ? [{ headId: ids.hostel!, amountPaise: R(more.hostel) }] : [])] },
    { label: "Even", dueDateKey: "2026-12-15", lines: [{ headId: ids.tuition!, amountPaise: R(tuition) / 2 }, ...(more.develop ? [{ headId: ids.develop!, amountPaise: R(more.develop) }] : [])] },
  ];
  const structure = async (programme: string, tuition: number, more: { develop?: number; hostel?: number } = {}, order: object = {}) =>
    createCollegeStructure(await desk(), { programmeId: ids[programme]!, yearOfStudy: 1, category: "OPEN", approvalRef: "ZZ/FRA/16", name: `ZZ ${programme}`, terms: terms(tuition, more), lateFeeSlabs: [], ...order });
  const row = async (id: string) => (await listCollegeStructures(await desk())).structures.find((s) => s.id === id)!;
  const notices = (who: string, key: string) => db.notification.count({ where: { userId: ids[who]!, titleKey: key } });

  it("exactly at the approved amount it is published, with hostel left out of the comparison; one paisa more waits", async () => {
    const at = await structure("pA", 100_000, { develop: 10_000, hostel: 60_000 }, { approvedPaise: R(110_000), approvedOn: "2026-06-20", approvedToSession: 2026 });
    expect(at.published).toBe(true);
    expect((await row(at.id)).approval).toMatchObject({ approvedPaise: R(110_000), comparedPaise: R(110_000), abovePaise: 0, waits: false, ended: false, reason: null });
    const over = await structure("pB", 100_000, { develop: 10_000 }, { approvedPaise: R(110_000) - 1 });
    expect(over.published).toBe(false);
    expect(await row(over.id)).toMatchObject({ published: false, approval: { abovePaise: 1, waits: true } });
    expect(await notices("principal", "collegeOffice.notifAboveApproved")).toBe(1);
    expect(await feesAboveWaiting(ids.college!)).toBe(1);
    ids.over = over.id;
  });

  it("while it waits nobody is asked for it, and the office cannot publish it by the other page or write the reason", async () => {
    await person("farid", "STUDENT");
    await db.programmeEnrolment.create({ data: { schoolId: ids.college!, studentMembershipId: ids.faridM!, programmeId: ids.pB!, yearOfEntry: 2026, category: "OPEN", quota: "CAP", status: "ACTIVE" } });
    expect((await raiseDemands(await desk(), { programmeId: ids.pB! })).noStructure.map((n) => n.studentMembershipId)).toEqual([ids.faridM]);
    await expect(publishStructure(await desk(), ids.over!)).rejects.toMatchObject({ key: "collegeOffice.refuseAboveApproved", vars: { charged: "₹1,10,000", approved: "₹1,09,999.99" } });
    const { POST } = await import("@/app/api/v1/accounts/fee-structures/[structureId]/above/route");
    const send = async () => POST(post({ reason: "ZZ a reason long enough", version: "x" }), { params: Promise.resolve({ structureId: ids.over! }) });
    for (const who of [desk, admin]) {
      await who();
      expect((await send()).status).toBe(403);
    }
    // The page's own form is no other way in: not for the desk's reason, and not for the principal's order.
    const { version } = (await row(ids.over!)).approval;
    const { aboveOrderAction } = await import("@/app/(app)/accounts/actions");
    for (const who of [desk, admin]) await expect(allowAboveOrder(await who(), ids.over!, { reason: "ZZ a reason long enough", version })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await aboveOrderAction(FORM_IDLE, form({ back: "/accounts/structures", structureId: ids.over!, reason: "ZZ a reason long enough", version }))).ok).toBeFalsy();
    await expect(saveFeeOrder(await principal(), ids.over!, { approvalRef: "ZZ/FRA/16", approvedPaise: R(200_000), version })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await send()).status, "an older page").toBe(409);
    expect((await db.feeStructure.findUniqueOrThrow({ where: { id: ids.over! } })).publishedAt).toBeNull();
  });

  it("the principal's page: the reason publishes it, two presses are one, and the desk is told once", async () => {
    const { default: Page } = await import("@/app/(app)/accounts/structures/page");
    const { aboveOrderAction } = await import("@/app/(app)/accounts/actions");
    const page = () => draw(Page({ searchParams: Promise.resolve({}) }));
    await desk();
    expect(await page()).toContain(`/admin/fees/structures/${ids.over}`);
    const { version } = (await row(ids.over!)).approval;
    await principal();
    const html = await page();
    expect(html).toContain(t("collegeOffice.abovePublish"));
    expect(html).toContain(t("collegeOffice.aboveNotPublished"));
    const fields = { back: "/accounts/structures", structureId: ids.over!, version };
    expect(await aboveOrderAction(FORM_IDLE, form({ ...fields, reason: "short" }))).toMatchObject({ ok: false, field: "reason", values: { reason: "short" } });
    const reason = "ZZ the revised order is awaited";
    expect((await Promise.all([1, 2].map(() => aboveOrderAction(FORM_IDLE, form({ ...fields, reason }))))).map((r) => r.ok)).toEqual([true, true]);
    expect(await row(ids.over!)).toMatchObject({ published: true, approval: { waits: false, abovePaise: 1, reason } });
    expect([await notices("accounts", "collegeOffice.notifAboveAllowed"), await notices("admin", "collegeOffice.notifAboveAllowed")]).toEqual([1, 1]);
    expect(await feesAboveWaiting(ids.college!)).toBe(0);
    expect(await raiseDemands(await desk(), { programmeId: ids.pB! })).toMatchObject({ noStructure: [], assigned: 1 });
    await principal();
    expect(await page()).toContain(reason);
  });

  it("a structure that waits is published when the office lowers it, or when the order's amount is put right; an older page is refused", async () => {
    const low = await structure("pC", 100_000, {}, { approvedPaise: R(90_000) });
    await updateStructure(await desk(), low.id, { name: "ZZ pC", gradeLevel: null, instalments: terms(90_000) });
    // Lowered and not yet published it waits for nobody's reason, and the page still says that nobody is on it.
    const { default: Page } = await import("@/app/(app)/accounts/structures/page");
    const page = () => draw(Page({ searchParams: Promise.resolve({}) }));
    expect(await row(low.id)).toMatchObject({ published: false, approval: { waits: false } });
    const html = await page();
    expect(html).toContain(t("collegeOffice.structureNotPublished"));
    expect(html).toContain(t("collegeOffice.structureOpenToPublish"));
    await principal();
    expect(await page()).not.toContain(t("collegeOffice.structureOpenToPublish"));
    await publishStructure(await desk(), low.id);
    expect(await page()).not.toContain(t("collegeOffice.structureNotPublished"));
    expect(await row(low.id)).toMatchObject({ published: true, approval: { abovePaise: 0 } });
    const typo = await structure("pD", 100_000, {}, { approvedPaise: R(10_000) });
    const { version } = typo.approval;
    const order = { approvalRef: "ZZ/FRA/17", approvedOn: "2026-06-20", approvedToSession: 2026, version };
    await expect(saveFeeOrder(await desk(), typo.id, { ...order, approvedOn: null, approvedToSession: null, approvedPaise: null })).rejects.toMatchObject({ key: "collegeOffice.refuseApprovedEmptied" });
    expect(await saveFeeOrder(await desk(), typo.id, { ...order, approvedPaise: R(100_000) })).toMatchObject({ published: true, waits: false });
    await expect(saveFeeOrder(await desk(), typo.id, { ...order, approvedPaise: R(80_000) })).rejects.toMatchObject({ key: "collegeOffice.refuseStructureChanged" });
  });

  it("an order corrected below a published fee leaves it published, drops the old reason and asks the principal again", async () => {
    const { version } = (await row(ids.over!)).approval;
    const asked = await notices("principal", "collegeOffice.notifAboveApproved");
    expect(await saveFeeOrder(await desk(), ids.over!, { approvalRef: "ZZ/FRA/16", approvedPaise: R(90_000), version })).toMatchObject({ published: true, waits: true, reason: null, abovePaise: R(20_000) });
    expect(await notices("principal", "collegeOffice.notifAboveApproved")).toBe(asked + 1);
    expect(await feesAboveWaiting(ids.college!)).toBe(1);
    const now = (await row(ids.over!)).approval;
    await allowAboveOrder(await principal(), ids.over!, { reason: "ZZ the difference goes back", version: now.version });
    expect((await row(ids.over!)).approval).toMatchObject({ waits: false, reason: "ZZ the difference goes back" });
  });

  it("the form: a blank amount publishes and the warning stays; an order that has ended is said; a day to come is refused at its box", async () => {
    const { structureAction, feeOrderAction } = await import("@/app/(app)/accounts/actions");
    const { default: Page } = await import("@/app/(app)/accounts/structures/page");
    const fields = { back: "/accounts/structures", programmeId: ids.pE!, yearOfStudy: "1", category: "OPEN", approvalRef: "ZZ/1", name: "ZZ pE", headId: ids.tuition!, term1Label: "Odd", term1Due: "2026-07-15", [`term1_${ids.tuition}`]: "50,000", approvedPaise: "", approvedOn: "", approvedToSession: "" };
    await desk();
    expect(await structureAction(FORM_IDLE, form({ ...fields, approvedOn: "2026-06-01" }))).toMatchObject({ ok: false, field: "approvedPaise", values: { [`term1_${ids.tuition}`]: "50,000" } });
    expect(await structureAction(FORM_IDLE, form({ ...fields, approvedPaise: "50,000", approvedOn: "2026-10-11" }))).toMatchObject({ ok: false, field: "approvedOn" });
    expect(await structureAction(FORM_IDLE, form(fields))).toMatchObject({ ok: true, message: t("collegeOffice.structureSaved"), note: t("collegeOffice.structureNotCompared") });
    const s = (await listCollegeStructures(await desk())).structures.find((x) => x.programmeId === ids.pE)!;
    const html = await draw(Page({ searchParams: Promise.resolve({ order: s.id }) }));
    expect(html).toContain(t("collegeOffice.approvedNotTyped"));
    expect(html).toContain(t("collegeOffice.orderSave"));
    expect(html).toContain(t("collegeOffice.approvedCompares"));
    const saved = await feeOrderAction(FORM_IDLE, form({ back: fields.back, structureId: s.id, version: s.approval.version, approvalRef: "ZZ/1", approvedPaise: "50,000", approvedOn: "", approvedToSession: "2025" }));
    expect(saved).toMatchObject({ ok: true, note: t("collegeOffice.structureOrderEnded") });
    expect((await row(s.id)).approval).toMatchObject({ ended: true, abovePaise: 0, waits: false });
    const over = await structureAction(FORM_IDLE, form({ ...fields, yearOfStudy: "2", approvedPaise: "40,000" }));
    expect(over).toMatchObject({ ok: true, note: t("collegeOffice.structureAboveWaits", { charged: "₹50,000", approved: "₹40,000" }) });
    expect(over.message).toBeUndefined();
  });

  it("the form pressed twice makes one structure", async () => {
    const make = async (ctx: ActiveContext) => createCollegeStructure(ctx, { programmeId: ids.pE!, yearOfStudy: 3, category: "SC", approvalRef: "ZZ/2", name: "ZZ twice", terms: terms(1_000), lateFeeSlabs: [] });
    const ctx = await desk();
    const pressed = await Promise.allSettled([make(ctx), make(ctx)]);
    expect(pressed.filter((p) => p.status === "fulfilled")).toHaveLength(1);
    expect(await db.feeStructure.count({ where: { schoolId: ids.college!, name: "ZZ twice" } })).toBe(1);
  });

  it("the principal's home counts it, another college cannot reach it, and a school's structure is published as before", async () => {
    const { principalCollege } = await import("@/lib/college-principal");
    const glance = await principalCollege(await principal());
    expect(glance.feesAboveWaiting).toBe(1);
    const { default: Home } = await import("@/app/(app)/principal/college/page");
    expect(await draw(Home())).toContain(t("collegeHub.approvalFeesAbove", { count: 1 }));
    await expect(saveFeeOrder(await as("otheradmin", "ADMIN", "other"), ids.over!, { approvalRef: "ZZ/9", approvedPaise: 1, version: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const { createStructure } = await import("@/lib/fees");
    const ctx = await as("schooladmin", "ADMIN", "school");
    const id = await createStructure(ctx, { name: "ZZ Class 5", gradeLevel: "5", instalments: [{ label: "Term 1", dueDateKey: "2026-07-01", lines: [{ headId: ids.schoolfee!, amountPaise: R(9_000) }] }] });
    await publishStructure(ctx, id);
    expect((await db.feeStructure.findUniqueOrThrow({ where: { id } })).publishedAt).not.toBeNull();
  });
});

describe("MONEY-04: the year's audited accounts by head", () => {
  const YEAR = 2025;
  const L = (lakhs: number) => R(lakhs * 100_000);
  const none = { paise: null, note: "" };
  const line = (paise: number | null, note = "", was: { paise: number | null; note: string } = none) => ({ paise, note, was });
  const type = async (lines: YearAccountSave["lines"], more: Partial<YearAccountSave> = {}) => saveYearAccount(await desk(), { year: YEAR, lines, ...more });
  const headOf = async (code: AccountHead, year = YEAR) => (await yearAccount(await desk(), year)).heads.find((h) => h.code === code)!;
  const upload = async (who: string) => {
    const fileId = `zz-gapmoney-${who}-${process.hrtime.bigint().toString(36)}`;
    await db.uploadTicket.create({ data: { userId: ids[who]!, fileId, mime: "application/pdf", size: 9 } });
    return fileId;
  };
  const pdf = () => new File([Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n")], "zz-accounts.pdf", { type: "application/pdf" });
  /** The page's own form as it was drawn for the desk, every box in it. */
  const drawn = async (year = YEAR) => {
    const o = await yearAccount(await desk(), year);
    const f = form({ back: `/accounts/year?year=${year}`, year: String(year), wasAuditorName: o.auditorName ?? "", wasAuditedOn: o.auditedOn ?? "", wasFile: o.fileId ?? "", auditorName: o.auditorName ?? "", auditedOn: o.auditedOn ?? "" });
    for (const h of o.heads) for (const [k, v] of Object.entries({ [`was_${h.code}`]: h.paise === null ? "" : String(h.paise), [`wasnote_${h.code}`]: h.note, [`amount_${h.code}`]: h.paise === null ? "" : String(h.paise / 100), [`note_${h.code}`]: h.note })) f.set(k, v);
    return f;
  };

  beforeAll(async () => {
    await person("iqac", "IQAC");
    await person("payer", "STUDENT");
    await db.schoolModule.create({ data: { schoolId: ids.college!, module: "IQAC" } });
    const paid = (rupees: number, at: string, more = {}) => ({ schoolId: ids.college!, studentMembershipId: ids.payerM!, amountPaise: R(rupees), method: "CASH", status: "PAID", paidAt: new Date(at), ...more });
    await db.feePayment.createMany({ data: [
      paid(1, "2025-03-31T18:00:00Z"), // 23:30 on 31 March 2025 at the college: the year before
      paid(10, "2025-03-31T19:00:00Z"), // half past midnight on 1 April 2025
      paid(100, "2026-03-31T18:00:00Z"), // 23:30 on 31 March 2026
      paid(1_000, "2026-03-31T19:00:00Z"), // half past midnight on 1 April 2026: the year after
      paid(10_000, "2025-12-01T06:00:00Z", { clientId: `scholarship-zz-${STAMP}` }),
      paid(100_000, "2025-12-02T06:00:00Z", { status: "REVERSED" }),
    ] });
    const run = (month: string, status: string, gross: number, employer: number) => ({ schoolId: ids.college!, month, status, grossPaise: BigInt(L(gross)), employerPaise: BigInt(L(employer)) });
    await db.payrollRun.createMany({ data: [run("2025-03", "PAID", 1, 0), run("2025-04", "PAID", 2, 0.2), run("2026-03", "LOCKED", 3, 0.3), run("2026-02", "DRAFT", 50, 0), run("2026-04", "PAID", 90, 0)] });
    const bill = (dateKey: string, lines: [string | null, number][]) => ({ schoolId: ids.college!, vendorName: "ZZ Supplies", dateKey, invoiceRef: `ZZ${process.hrtime.bigint().toString(36)}`, location: "Store", totalPaise: lines.reduce((a, [, x]) => a + L(x), 0), linesJson: JSON.stringify(lines.map(([head, x]) => ({ itemCode: null, description: "ZZ", quantity: 1, unitPaise: L(x), totalPaise: L(x), head }))) });
    await db.purchaseRecord.createMany({ data: [bill("2025-04-01", [["BOOKS", 1], ["JOURNALS", 2]]), bill("2026-03-31", [["EQUIPMENT", 4], [null, 0.5]]), bill("2026-04-01", [["EQUIPMENT", 8]]), bill("2025-03-31", [["MAINTENANCE", 16]])] });
  });

  it("nothing typed: every head is empty and not 0, and beside it stands what was recorded from 1 April to 31 March by the college's own clock", async () => {
    const o = await yearAccount(await desk());
    expect(o.year).toBe(YEAR);
    expect(o.years).toHaveLength(10);
    expect(o.years[0]).toBe(YEAR);
    expect(o.heads.map((h) => h.code)).toEqual(ACCOUNT_HEADS.map((h) => h.code));
    expect(o.heads.every((h) => h.paise === null)).toBe(true);
    const beside = Object.fromEntries(o.heads.filter((h) => h.platformPaise !== null).map((h) => [h.code, h.platformPaise]));
    expect(beside).toEqual({ FEES: R(10_110), SALARIES: L(5.5), LABORATORIES: L(4), LIBRARY: L(3) });
    expect(o.unheadedBillsPaise).toBe(L(0.5));
    expect(o.income).toEqual({ typedPaise: 0, empty: 8 });
    expect(o.accreditation.total).toMatchObject({ paise: null });
    // The year before and the academic year's own table are as they were.
    expect((await headOf("MAINTENANCE", 2024)).platformPaise).toBe(L(16));
    expect((await headOf("FEES", 2024)).platformPaise).toBe(R(1));
  });

  it("the three amounts come from the heads, and only once every head of each is typed: salaries are out, books are no infrastructure", async () => {
    const amounts: Partial<Record<AccountHead, number>> = { MAINTENANCE: 6, CONSUMABLES: 2, RESEARCH: 1, COUNCIL_FEES: 1, ACTIVITIES: 1, STUDENT_AID: 0, HOSTEL_TRANSPORT: 3, OFFICE: 4, OTHER_SPENDING: 0, BUILDINGS: 10, LABORATORIES: 5, LIBRARY: 3, FURNITURE: 2 };
    await type({ ...Object.fromEntries(Object.entries(amounts).map(([k, v]) => [k, line(L(v))])), SALARIES: line(L(90), "as in the auditor's schedule 7"), GRANTS: line(L(12)) });
    const before = await yearAccount(await desk());
    expect(before.accreditation).toEqual({ total: { paise: null, empty: ["OTHER_CAPITAL"] }, infra: { paise: null, empty: ["OTHER_CAPITAL"] }, maintenance: { paise: L(6), empty: [] } });
    expect(before.heads.find((h) => h.code === "STUDENT_AID")!.paise).toBe(0);
    await type({ OTHER_CAPITAL: line(0) });
    const o = await yearAccount(await desk());
    expect(o.accreditation).toEqual({ total: { paise: L(38), empty: [] }, infra: { paise: L(17), empty: [] }, maintenance: { paise: L(6), empty: [] } });
    expect(o.spending).toEqual({ typedPaise: L(128), empty: 0 });
    expect(o.heads.find((h) => h.code === "SALARIES")).toMatchObject({ paise: L(90), note: "as in the auditor's schedule 7", platformPaise: L(5.5) });
  });

  it("two people at two heads both stand; at the same head the older page is refused, and the same change twice is one", async () => {
    const was = { paise: L(12), note: "" };
    await Promise.all([type({ DONATIONS: line(L(1)) }), type({ INTEREST: line(L(2)) }), type({ RENT_RECEIVED: line(L(3)) })]);
    const o = await yearAccount(await desk());
    expect(["DONATIONS", "INTEREST", "RENT_RECEIVED"].map((c) => o.heads.find((h) => h.code === c)!.paise)).toEqual([L(1), L(2), L(3)]);
    await type({ GRANTS: line(L(13), "", was) });
    await expect(type({ GRANTS: line(L(14), "", was), CONSULTANCY: line(L(9)) })).rejects.toMatchObject({ key: "collegeOffice.refuseYearChanged", field: "GRANTS" });
    expect((await headOf("GRANTS")).paise).toBe(L(13));
    expect((await headOf("CONSULTANCY")).paise).toBeNull();
    expect(await type({ GRANTS: line(L(13), "", was) })).toEqual({ year: YEAR, changed: 0 });
    // An amount emptied is not typed again, and its note goes with it.
    await type({ RENT_RECEIVED: line(null, "", { paise: L(3), note: "" }) });
    expect((await headOf("RENT_RECEIVED")).paise).toBeNull();
    await expect(type({ RENT_RECEIVED: line(null, "the hall") })).rejects.toMatchObject({ key: "collegeOffice.refuseYearNoteAlone", field: "RENT_RECEIVED" });
  });

  it("only a year that is over: 31 March is still the year, 1 April at the college is not", async () => {
    await expect(type({ FEES: line(1) }, { year: 2026 })).rejects.toMatchObject({ key: "collegeOffice.refuseYearNotOver" });
    vi.setSystemTime(new Date("2027-03-31T18:00:00Z"));
    expect((await yearAccount(await desk())).year).toBe(2025);
    vi.setSystemTime(new Date("2027-03-31T19:00:00Z"));
    expect((await yearAccount(await desk())).year).toBe(2026);
    vi.setSystemTime(NOW);
  });

  it("the auditor: a name with the day, the day after the year and not to come; the paper is the desk's own fresh upload, replaced or taken off", async () => {
    const auditor = (name: string, auditedOn: string | null, was: { name: string; auditedOn: string | null } = { name: "", auditedOn: null }) => ({ auditor: { name, auditedOn, was } });
    await expect(type({}, auditor("ZZ Auditors", null))).rejects.toMatchObject({ key: "collegeOffice.refuseAuditorHalf", field: "auditedOn" });
    await expect(type({}, auditor("ZZ Auditors", "2026-03-31"))).rejects.toMatchObject({ key: "collegeOffice.refuseAuditedOn" });
    await expect(type({}, auditor("ZZ Auditors", "2026-10-11"))).rejects.toMatchObject({ key: "collegeOffice.refuseAuditedOn" });
    await expect(type({}, { fileId: await upload("admin"), fileWas: null })).rejects.toMatchObject({ key: "iqac.refuseFile" });
    const first = await upload("accounts");
    await type({}, { fileId: first, fileWas: null });
    await expect(type({}, { fileId: await upload("accounts"), fileWas: null })).rejects.toMatchObject({ key: "collegeOffice.refuseYearChanged", field: "fileId" });
    expect((await yearAccount(await desk())).fileId).toBe(first);
    await type({}, { fileId: null, fileWas: first });
    expect((await yearAccount(await desk())).fileId).toBeNull();
  });

  it("who may not: the college office while somebody holds the desk, the principal, the quality cell, a teacher, another college, a school", async () => {
    await expect(saveYearAccount(await admin(), { year: YEAR, lines: { FEES: line(1) } })).rejects.toMatchObject({ key: "collegeOffice.refuseYearAccounts" });
    for (const [who, role] of [["principal", "PRINCIPAL"], ["iqac", "IQAC"], ["teacher", "FACULTY"]] as const) await expect(saveYearAccount(await as(who, role), { year: YEAR, lines: { FEES: line(1) } })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(as("teacher", "FACULTY").then((ctx) => yearAccount(ctx))).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await yearAccount(await as("otheradmin", "ADMIN", "other"))).heads.every((h) => h.paise === null && h.platformPaise === null)).toBe(true);
    await expect(as("schooladmin", "ADMIN", "school").then((ctx) => yearAccount(ctx))).rejects.toBeTruthy();
    // Nobody holds the desk at the other college, so its office types there.
    expect(await saveYearAccount(await as("otheradmin", "ADMIN", "other"), { year: YEAR, lines: { FEES: line(L(1)) } })).toEqual({ year: YEAR, changed: 1 });
    expect((await headOf("FEES")).paise).toBeNull();
  });

  it("the form sends only what was changed, a refusal stands at its box, and a year left as it was says so", async () => {
    const { yearAccountAction } = await import("@/app/(app)/accounts/actions");
    const f = await drawn();
    expect(await yearAccountAction(FORM_IDLE, f)).toMatchObject({ ok: true, note: t("collegeOffice.yearNothingChanged") });
    f.set("amount_FEES", "1,50,00,000.50");
    f.set("note_FEES", "schedule 1");
    f.set("amount_INTEREST", "two lakh");
    expect(await yearAccountAction(FORM_IDLE, f)).toMatchObject({ ok: false, field: "amount_INTEREST", values: { amount_FEES: "1,50,00,000.50" } });
    // Somebody else types another head meanwhile: the older page does not write over it.
    await type({ CONSULTANCY: line(L(4)) });
    f.set("amount_INTEREST", "200000");
    expect(await yearAccountAction(FORM_IDLE, f)).toMatchObject({ ok: true, message: t("collegeOffice.yearSaved") });
    expect(await headOf("FEES")).toMatchObject({ paise: 1_500_000_050, note: "schedule 1" });
    expect((await headOf("CONSULTANCY")).paise).toBe(L(4));
    const g = await drawn();
    g.set("auditorName", "ZZ Auditors");
    expect(await yearAccountAction(FORM_IDLE, g)).toMatchObject({ ok: false, field: "auditedOn" });
    const said = (await db.auditLog.findMany({ where: { schoolId: ids.college!, action: "college.accounts.year" } })).map((x) => JSON.stringify(x));
    expect(said.filter((x) => x.includes("FEES") && x.includes("1500000050"))).toHaveLength(1);
    expect(said.some((x) => x.includes("schedule"))).toBe(false);
  });

  it("the page: the desk has a box for every head with the records under it; the principal, the office and the quality cell read, and the sheet has every typed year", async () => {
    const { default: Page } = await import("@/app/(app)/accounts/year/page");
    const page = async (ctx: Promise<ActiveContext>, year = String(YEAR)) => {
      await ctx;
      return draw(Page({ searchParams: Promise.resolve({ year }) }));
    };
    const html = await page(desk());
    for (const h of ACCOUNT_HEADS) expect(html).toContain(`name="amount_${h.code}"`);
    expect(html).toContain('value="15000000.50"');
    expect(html).toContain("Recorded here: ₹10,110");
    expect(html).toContain("in bills marked Books, Journals, E-resources");
    expect(html).toContain(t("collegeOffice.yearNotAudited"));
    expect(html).toContain("no head, so they stand beside none below");
    for (const [who, role] of [["principal", "PRINCIPAL"], ["admin", "ADMIN"], ["iqac", "IQAC"]] as const) {
      const read = await page(as(who, role));
      expect(read).toContain('data-testid="year-heads"');
      expect(read).not.toContain('name="amount_FEES"');
      expect(read).toContain(t("collegeOffice.yearNotTyped"));
      expect(read.includes(t("collegeOffice.refuseYearAccounts"))).toBe(role === "ADMIN");
    }
    expect(await page(as("schooladmin", "ADMIN", "school"))).toContain(t("collegeOffice.notCollegeTitle"));
    const empty = await page(desk(), "2023");
    expect(empty).toContain(t("collegeOffice.yearNothingTyped"));
    expect(empty).toContain(t("collegeOffice.yearRecordedNone"));
    await type({ SALARIES: line(L(80)) }, { year: 2024 });
    const { csv } = await yearHeadsSheet(await as("iqac", "IQAC"), t);
    const rows = csv.replace("\uFEFF", "").split("\r\n");
    expect(rows[0]).toContain("April 2025 to March 2026,April 2024 to March 2025");
    expect(rows.find((x) => x.includes("Salaries"))).toMatch(/9000000\.00,8000000\.00$/);
    expect(rows.find((x) => x.startsWith("Research,"))).toMatch(/100000\.00,Not recorded$/);
  });

  it("the doors: the year read whole, a save, and an amount past the ceiling refused", async () => {
    const { GET, POST } = await import("@/app/api/v1/accounts/year/route");
    await as("iqac", "IQAC");
    const read = (await (await GET(new Request("http://localhost/api/v1/accounts/year?year=2025"))).json()) as { heads: unknown[]; canType: boolean };
    expect(read.heads).toHaveLength(ACCOUNT_HEADS.length);
    expect(read.canType).toBe(false);
    expect((await POST(post({ year: YEAR, lines: {} }))).status).toBe(403);
    await desk();
    expect((await POST(post({ year: 2023, lines: { FEES: line(5) } }))).status).toBe(200);
    expect((await POST(post({ year: 2023, lines: { INTEREST: line(1_000_000_000_001) } }))).status).toBe(422);
    expect((await POST(post({ year: 2023, lines: { NOT_A_HEAD: line(1) } }))).status).toBe(422);
    expect((await GET(new Request("http://localhost/api/v1/accounts/year?year=2026"))).status).toBe(422);
  });

  it("the quality cell is offered the three amounts, never given them: one tick fills the empty boxes with a document, and what was typed stands", async () => {
    const { EnteredFigures } = await import("@/components/iqac/entered-figures");
    const { saveInputsAction } = await import("@/app/(app)/iqac/actions");
    const cycle = (await db.accreditationCycle.create({ data: { schoolId: ids.college!, framework: "AFFILIATED_UG", institutionType: "COLLEGE", windowFrom: "2021-06-01", windowTo: "2026-05-31", createdByUserId: ids.iqac! }, select: { id: true } })).id;
    const coordinator = () => as("iqac", "IQAC");
    const offered = async (year = YEAR) => {
      const p = await predictorFor(await coordinator(), cycle);
      return { of: p.spendingYears!.find((y) => y.year === year)!.accounts, html: await draw(EnteredFigures({ t, predictor: p, back: "/iqac/predictor" })) };
    };
    const before = await offered();
    expect(before.of).toEqual({ audited: false, total: 38, infra: 17, maintenance: 6 });
    expect(before.html).toContain("The auditor's day is not typed yet");
    expect(before.html).not.toContain('name="take_2025"');
    // A year with some heads alone has no sum.
    await type({ SALARIES: line(L(80)) }, { year: 2024 });
    expect((await offered(2024)).of).toEqual({ audited: false, total: null, infra: null, maintenance: null });
    expect((await offered(2022)).of).toBeUndefined();

    await type({}, { auditor: { name: "ZZ Auditors", auditedOn: "2026-09-20", was: { name: "", auditedOn: null } } });
    const after = await offered();
    expect(after.html).toContain('name="take_2025"');
    expect(after.html).toContain('name="accounts_NON_SALARY_EXPENDITURE_LAKHS_2025"');
    const stored = async () => readEntered((await db.accreditationCycle.findUniqueOrThrow({ where: { id: cycle }, select: { enteredJson: true } })).enteredJson).byYear ?? {};
    expect(await stored()).toEqual({});

    const boxes = (typed: Record<string, string> = {}) => form({ cycleId: cycle, back: "/iqac/predictor", take_2025: "1", ...Object.fromEntries([["NON_SALARY_EXPENDITURE_LAKHS", "38"], ["INFRA_EXPENDITURE_LAKHS", "17"], ["MAINTENANCE_EXPENDITURE_LAKHS", "6"]].flatMap(([k, v]) => [[`accounts_${k}_2025`, v!], [`was_yr_${k}_2025`, ""], [`yr_${k}_2025`, typed[k!] ?? ""], [`was_yr_${k}_2023`, ""], [`yr_${k}_2023`, ""]])) });
    await coordinator();
    expect(await saveInputsAction(FORM_IDLE, boxes())).toMatchObject({ ok: false, field: "file" });
    const f = boxes({ MAINTENANCE_EXPENDITURE_LAKHS: "5.5" });
    f.set("file", pdf());
    expect(await saveInputsAction(FORM_IDLE, f)).toMatchObject({ ok: true });
    const values = Object.fromEntries(Object.entries(await stored()).map(([k, years]) => [k, Object.fromEntries(Object.entries(years).map(([y, v]) => [y, v.value]))]));
    expect(values).toEqual({ NON_SALARY_EXPENDITURE_LAKHS: { 2025: 38 }, INFRA_EXPENDITURE_LAKHS: { 2025: 17 }, MAINTENANCE_EXPENDITURE_LAKHS: { 2025: 5.5 } });

    // The accounts office changes a head afterwards: the coordinator is shown it, and the saved figure stays.
    await type({ OFFICE: line(L(5), "", { paise: L(4), note: "" }) });
    const later = await offered();
    expect(later.of!.total).toBe(39);
    expect(later.html).not.toContain('name="take_2025"');
    expect((await stored()).NON_SALARY_EXPENDITURE_LAKHS!["2025"]!.value).toBe(38);
  });

  it("two parts that round up never pass a total that rounds down", async () => {
    const { offeredAmounts } = await import("@/lib/year-account-heads");
    const all = Object.fromEntries(ACCOUNT_HEADS.map((h) => [h.code, { paise: 0 }]));
    await db.yearAccount.create({ data: { schoolId: ids.other!, year: 2021, auditedOn: "2022-09-01", linesJson: JSON.stringify({ ...all, BUILDINGS: { paise: R(500_500) }, MAINTENANCE: { paise: R(499_500) }, GONE: { paise: 5 } }) } });
    const a = (await offeredAmounts(ids.other!, [2021])).get(2021)!;
    expect(a.infra! + a.maintenance!).toBeLessThanOrEqual(a.total! + 1e-6);
    expect(a.total).toBeLessThanOrEqual(10.01);
  });
});

describe("MONEY-11: the yearly fee proposal to the State's authority", () => {
  // On 10 October 2026 the proposal due is the one for the session 2027-28, with the accounts of April 2025 to March 2026.
  const SESSION = 2027;
  type Part<P extends FeeProposalSave["part"]> = Omit<Extract<FeeProposalSave, { part: P }>, "part" | "year" | "version">;
  const see = async (year = SESSION) => feeProposal(await desk(), year);
  /** One part, sent with the version that stands unless an older one is given. */
  const put = async <P extends FeeProposalSave["part"]>(part: P, body: Part<P>, year = SESSION, version?: string) => {
    const now = (await see(year)).versions;
    const mine = { SENT: now.sent, ORDERS: now.orders, COURSES: now.courses, LINES: now.lines, STUDENTS: now.students, FILL: now.courses, START: "", REMOVE: "" }[part];
    return saveFeeProposal(await desk(), { part, year, version: version ?? mine, ...body } as FeeProposalSave);
  };
  const course = (key: string, yearOfStudy: number | null, asked: number | null, interim: number | null = null, final: number | null = null) => ({ programmeId: ids[key]!, yearOfStudy, askedPaise: asked === null ? null : R(asked), interimPaise: interim === null ? null : R(interim), finalPaise: final === null ? null : R(final) });
  const at = async <T>(iso: string, work: () => Promise<T>): Promise<T> => {
    vi.setSystemTime(new Date(iso));
    try {
      return await work();
    } finally {
      vi.setSystemTime(NOW);
    }
  };
  const orders = (more: Partial<Part<"ORDERS">>): Part<"ORDERS"> => ({ interimOrderOn: null, finalOrderOn: null, reviewAskedOn: null, ...more });
  const told = (who: string, key: string) => db.notification.count({ where: { userId: ids[who]!, titleKey: key } });
  const cellOf = async (programme: string, kind: string, year: number) => (await see()).students.find((x) => x.programmeId === ids[programme] && x.admissionKind === kind && x.year === year);

  beforeAll(async () => {
    await db.school.update({ where: { id: ids.college! }, data: { region: "Maharashtra", streamsJson: JSON.stringify(["ENGINEERING"]) } });
    // Three on programme D since 2026: two through the CAP and one on a management seat; one more joined in 2024 with no seat kind on record.
    const student = async (who: string, entry: number, quota: string | null) => {
      await person(who, "STUDENT");
      const scheme = await db.scheme.findFirst({ where: { programmeId: ids.pD! }, select: { id: true } }) ?? (await db.scheme.create({ data: { schoolId: ids.college!, programmeId: ids.pD!, name: "ZZ 2024", effectiveYear: 2024 }, select: { id: true } }));
      await db.studentProgramme.create({ data: { schoolId: ids.college!, studentMembershipId: ids[`${who}M`]!, programmeId: ids.pD!, schemeId: scheme.id, entryYear: entry, yearOfStudy: 2026 - entry + 1, semester: (2026 - entry) * 2 + 1 } });
      if (quota) await db.programmeEnrolment.create({ data: { schoolId: ids.college!, studentMembershipId: ids[`${who}M`]!, programmeId: ids.pD!, yearOfEntry: entry, category: "OPEN", quota, status: "ACTIVE" } });
    };
    await student("capone", 2026, "CAP");
    await student("captwo", 2026, "CAP");
    await student("manage", 2026, "MANAGEMENT");
    await student("older", 2024, null);
  });

  it("the calendar: one State's Act, for colleges not wholly aided that teach the courses it is built for", () => {
    const row = REGULATOR_DEADLINES.find((r) => r.code === "FEE_PROPOSAL")!;
    const college = { kind: "COLLEGE", aicteApprovalRef: null, naacGrade: null, streams: ["ENGINEERING"], region: "Maharashtra", aid: null as string | null };
    expect(deadlineApplies(row, college)).toBe(true);
    expect(deadlineApplies(row, { ...college, region: " maharashtra " })).toBe(true);
    expect(deadlineApplies(row, { ...college, region: "Karnataka" })).toBe(false);
    expect(deadlineApplies(row, { ...college, region: null })).toBe(false);
    expect(deadlineApplies(row, { ...college, aid: "AIDED" })).toBe(false);
    expect(deadlineApplies(row, { ...college, aid: "PARTLY" })).toBe(true);
    expect(deadlineApplies(row, { ...college, streams: ["ARTS"] })).toBe(false);
    expect(deadlineApplies(row, { ...college, kind: "SCHOOL" })).toBe(false);
  });

  it("nothing started: the session due next, its days, and no year called missed for want of a record", async () => {
    const p = await feeProposal(await desk());
    expect(p).toMatchObject({ year: SESSION, stage: "NOT_STARTED", bound: true, accountYear: 2025, dates: { dueOn: "2026-10-31", lateOn: "2026-12-31", decisionBy: null, reviewBy: null }, missed: [], cut: [], canWrite: true });
    await expect(put("COURSES", { courses: [] })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalNotStarted" });
    expect(await put("START", {})).toEqual({ year: SESSION, changed: 1 });
    expect(await put("START", {})).toEqual({ year: SESSION, changed: 0 });
    // A session started by mistake goes while it holds nothing.
    await put("START", {}, 2021);
    expect(await put("REMOVE", {}, 2021)).toEqual({ year: 2021, changed: 1 });
    expect((await see(2021)).stage).toBe("NOT_STARTED");
    await expect(put("START", {}, 2028)).rejects.toMatchObject({ key: "collegeOffice.refuseProposalYear" });
  });

  it("31 October is still in time by the college's clock, 1 November is late, and after 31 December it is missed", async () => {
    const stage = (iso: string) => at(iso, async () => (await see()).stage);
    expect(await stage("2026-10-31T18:00:00Z")).toBe("OPEN");
    expect(await stage("2026-10-31T19:00:00Z")).toBe("LATE");
    expect(await stage("2026-12-31T18:00:00Z")).toBe("LATE");
    expect(await stage("2026-12-31T19:00:00Z")).toBe("MISSED");
  });

  it("one missed session keeps the old fee; two in a row cut the last approved one by 20 per cent; a session with no record stops the count", async () => {
    // 2024-25 was approved at Rs 1,00,000; 2025-26 and 2026-27 stand here with no day of sending.
    for (const y of [2023, 2024, 2026]) await put("START", {}, y);
    await put("SENT", { sentOn: "2023-10-20", applicationNumber: "", lateCause: "" }, 2024);
    await put("ORDERS", orders({ finalOrderOn: "2024-02-10" }), 2024);
    await put("COURSES", { courses: [course("pD", null, null, null, 100_000)] }, 2024);
    // 2025-26 has no record yet, so 2026-27 stands alone.
    let p = await see();
    expect(p.missed).toEqual([2026]);
    expect(p.cut).toEqual([]);
    await put("START", {}, 2025);
    p = await see();
    expect(p.missed).toEqual([2026, 2025]);
    expect(p.cut).toEqual([{ programmeName: "ZZD · ZZ Programme D", yearOfStudy: null, session: 2024, approvedPaise: R(100_000), afterPaise: R(80_000) }]);
    // The proposal for this session ends the run once it is sent.
    await put("SENT", { sentOn: "2026-10-09", applicationNumber: "", lateCause: "" });
    expect((await see()).missed).toEqual([]);
    await put("SENT", { sentOn: null, applicationNumber: "", lateCause: "" });
    expect((await see()).missed).toHaveLength(2);
  });

  it("the cost sheet: a line typed stands, the empty ones are taken from the year's accounts, and an older page is refused", async () => {
    const accounts = new Map((await yearAccount(await desk(), 2025)).heads.map((h) => [h.code, h.paise]));
    expect(accounts.get("SALARIES")).toBeGreaterThan(0);
    const before = (await see()).versions.lines;
    await put("LINES", { lines: { SALARIES: R(5), DEPRECIATION: R(7_00_000), GRATUITY: 0 }, take: true });
    const lines = new Map((await see()).lines.map((l) => [l.code, l]));
    expect(lines.get("SALARIES")).toMatchObject({ paise: R(5), from: "TYPED", accountPaise: accounts.get("SALARIES") });
    expect(lines.get("MAINTENANCE")).toMatchObject({ paise: accounts.get("MAINTENANCE"), from: "YEAR_ACCOUNT" });
    expect(lines.get("DEPRECIATION")).toMatchObject({ paise: R(7_00_000), from: "TYPED", side: "APART", accountPaise: null });
    expect(lines.get("GRATUITY")).toMatchObject({ paise: 0 });
    expect(lines.get("WATER")).toMatchObject({ paise: null, from: null });
    expect(lines.get("RENT_RECEIVED"), "not typed in the accounts either").toMatchObject({ paise: null });
    await expect(put("LINES", { lines: { WATER: R(1) }, take: false }, SESSION, before)).rejects.toMatchObject({ key: "collegeOffice.refuseYearChanged", status: 409 });
    expect((await see()).lines.find((l) => l.code === "SALARIES")!.paise).toBe(R(5));
  });

  it("six sessions of students: the records are counted by kind of admission, taken where a course is empty, and earlier ones are typed", async () => {
    expect(await cellOf("pD", "CAP", 2026)).toMatchObject({ recorded: 2, students: null });
    expect(await cellOf("pD", "MANAGEMENT", 2026)).toMatchObject({ recorded: 1 });
    expect(await cellOf("pD", "NOT_RECORDED", 2024)).toMatchObject({ recorded: 1 });
    expect(await cellOf("pD", "CAP", 2025)).toBeUndefined();
    await put("STUDENTS", { studentsYear: 2021, students: [{ programmeId: ids.pD!, admissionKind: "CAP", students: 60 }], take: false });
    await put("STUDENTS", { studentsYear: 2026, students: [{ programmeId: ids.pE!, admissionKind: "CAP", students: 3 }], take: true });
    expect(await cellOf("pD", "CAP", 2021)).toMatchObject({ students: 60, from: "TYPED", recorded: 0 });
    expect(await cellOf("pD", "CAP", 2026)).toMatchObject({ students: 2, from: "RECORDS" });
    expect(await cellOf("pD", "TFWS", 2026), "nobody on such a seat is on record").toMatchObject({ students: 0 });
    expect(await cellOf("pE", "CAP", 2026)).toMatchObject({ students: 3, from: "TYPED" });
    // Taken once more: the course that holds a number is not counted again.
    await put("STUDENTS", { studentsYear: 2026, students: [{ programmeId: ids.pD!, admissionKind: "CAP", students: 5 }], take: true });
    expect(await cellOf("pD", "CAP", 2026)).toMatchObject({ students: 5, from: "TYPED" });
    expect(await cellOf("pD", "MANAGEMENT", 2026), "the course was typed, so its other kinds are as they were sent: empty").toMatchObject({ students: null });
    await expect(put("STUDENTS", { studentsYear: 2027, students: [], take: false })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalStudentsYear" });
    await expect(put("STUDENTS", { studentsYear: 2022, students: [{ programmeId: "zz-no-such", admissionKind: "CAP", students: 1 }], take: false })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalCourse" });
  });

  it("the amounts by course: a course once for a year of study, within its years, and no order before it is sent", async () => {
    await expect(put("COURSES", { courses: [course("pD", 1, 1), course("pD", 1, 2)] })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalTwice" });
    await expect(put("COURSES", { courses: [course("pD", 5, 1)] })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalStudyYear", vars: { n: 4 } });
    await expect(put("COURSES", { courses: [course("pD", 1, 1, null, 1)] })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalNotSent" });
    await db.programme.update({ where: { id: ids.pE! }, data: { archivedAt: NOW } });
    await expect(put("COURSES", { courses: [course("pE", 1, 1)] })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalClosed" });
    await db.programme.update({ where: { id: ids.pE! }, data: { archivedAt: null, durationYears: 1 } });
    await expect(put("COURSES", { courses: [course("pE", 2, 1)] })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalStudyYearOne" });
    await db.programme.update({ where: { id: ids.pE! }, data: { durationYears: 4 } });
    expect(await put("COURSES", { courses: [course("pD", 1, 120_000), course("pD", 2, 110_000), course("pE", null, 90_000), course("pC", 1, null)] })).toMatchObject({ changed: 3 });
    expect((await see()).courses.map((c) => [c.programmeName, c.yearOfStudy, c.askedPaise])).toEqual([["ZZD · ZZ Programme D", 1, R(120_000)], ["ZZD · ZZ Programme D", 2, R(110_000)], ["ZZE · ZZ Programme E", null, R(90_000)]]);
  });

  it("sent after 31 October it needs a cause; what was sent is closed until the day is taken off again", async () => {
    await at("2026-11-05T06:00:00Z", async () => {
      await expect(put("SENT", { sentOn: "2026-11-05", applicationNumber: "FRA/27/1", lateCause: "" })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalCause", field: "lateCause" });
      await expect(put("SENT", { sentOn: "2026-11-06", applicationNumber: "", lateCause: "ZZ" })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalSentOn" });
      await put("SENT", { sentOn: "2026-11-05", applicationNumber: "FRA/27/1", lateCause: "ZZ the auditor's paper came late" });
      expect(await see()).toMatchObject({ stage: "SENT", lateCause: "ZZ the auditor's paper came late", dates: { decisionBy: "2027-03-05" } });
      await put("SENT", { sentOn: "2026-10-31", applicationNumber: "FRA/27/1", lateCause: "ZZ kept by no mistake" });
      expect((await see()).lateCause, "in time, so there is no cause to keep").toBeNull();
    });
    // After the last day even with good cause it is written down, and the page says to ask whether it was taken.
    await at("2027-01-05T06:00:00Z", async () => {
      const { default: Page } = await import("@/app/(app)/accounts/fee-proposal/page");
      const warned = async (sentOn: string) => {
        await put("SENT", { sentOn, applicationNumber: "FRA/27/1", lateCause: "ZZ the auditor's paper came late" });
        return (await draw(Page({ searchParams: Promise.resolve({ year: String(SESSION) }) }))).includes('data-testid="proposal-too-late"');
      };
      expect(await warned("2026-12-31")).toBe(false);
      expect(await warned("2027-01-01")).toBe(true);
    });
    await put("SENT", { sentOn: "2026-10-08", applicationNumber: "FRA/27/1", lateCause: "" });
    await expect(put("LINES", { lines: { WATER: R(1) }, take: false })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalSent" });
    await expect(put("STUDENTS", { studentsYear: 2022, students: [{ programmeId: ids.pD!, admissionKind: "CAP", students: 1 }], take: false })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalSent" });
    await expect(put("COURSES", { courses: [course("pD", 1, 125_000), course("pD", 2, 110_000), course("pE", null, 90_000)] })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalSent" });
    await expect(put("REMOVE", {})).rejects.toMatchObject({ key: "collegeOffice.refuseProposalHolds" });
    const log = (await db.auditLog.findMany({ where: { schoolId: ids.college!, action: "college.fees.proposal" }, select: { meta: true } })).map((x) => JSON.stringify(x.meta));
    expect(log.some((x) => x.includes("SENT"))).toBe(true);
    expect(log.some((x) => x.includes("auditor's paper")), "the cause is not copied into the log").toBe(false);
  });

  it("the orders: the principal is told once of the final one with the last day for a review, which is 15 days on", async () => {
    await expect(put("ORDERS", orders({ finalOrderOn: "2026-10-07" }))).rejects.toMatchObject({ key: "collegeOffice.refuseProposalOrderDay", field: "finalOrderOn" });
    await expect(put("ORDERS", orders({ reviewAskedOn: "2026-10-09" }))).rejects.toMatchObject({ key: "collegeOffice.refuseProposalReview" });
    const upload = async (who: string) => {
      const fileId = `zz-gapmoney-fra-${process.hrtime.bigint().toString(36)}`;
      await db.uploadTicket.create({ data: { userId: ids[who]!, fileId, mime: "application/pdf", size: 9 } });
      return fileId;
    };
    await expect(put("ORDERS", orders({ finalOrderOn: "2026-10-09", orderFileId: await upload("admin") }))).rejects.toMatchObject({ key: "iqac.refuseFile", field: "orderFileId" });
    const interim = await upload("accounts");
    await put("ORDERS", orders({ interimOrderOn: "2026-10-08", interimFileId: interim }));
    expect((await see()).stage).toBe("INTERIM");
    const older = (await see()).versions.orders;
    const final = await upload("accounts");
    const both = orders({ interimOrderOn: "2026-10-08", finalOrderOn: "2026-10-09", orderFileId: final });
    await put("ORDERS", both);
    expect(await see()).toMatchObject({ stage: "FINAL", interimFileId: interim, orderFileId: final, dates: { reviewBy: "2026-10-24" } });
    expect(await told("principal", "collegeOffice.notifFeeFinalReview")).toBe(1);
    // The same press again is nothing; an older page with other days is refused.
    expect((await put("ORDERS", { ...both, orderFileId: undefined }, SESSION, older)).changed).toBe(0);
    await expect(put("ORDERS", orders({ interimOrderOn: "2026-10-08", finalOrderOn: "2026-10-10" }), SESSION, older)).rejects.toMatchObject({ status: 409 });
    await put("ORDERS", orders({ interimOrderOn: "2026-10-08", finalOrderOn: "2026-10-09", reviewAskedOn: "2026-10-10" }));
    // The review's own order comes after the day the review was asked.
    await at("2026-11-20T06:00:00Z", () => put("ORDERS", orders({ interimOrderOn: "2026-10-08", finalOrderOn: "2026-11-15", reviewAskedOn: "2026-10-10" })));
    await put("ORDERS", orders({ interimOrderOn: "2026-10-08", finalOrderOn: "2026-10-09", reviewAskedOn: "2026-10-10" }));
    expect(await told("principal", "collegeOffice.notifFeeFinalReview")).toBe(1);
    await expect(put("SENT", { sentOn: null, applicationNumber: "", lateCause: "" })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalOrdered" });
    const { authorizeFileRead } = await import("@/lib/files");
    expect((await authorizeFileRead(final, await principal())).allowed).toBe(true);
    expect((await authorizeFileRead(final, await as("teacher", "FACULTY"))).allowed).toBe(false);
  });

  it("the final order is written on the session's structures by course and year of study; what is above goes to the principal; the second press changes nothing", async () => {
    const fill = async (version?: string) => put("FILL", { approvalRef: "FRA/ORDER/27/9", ordersVersion: (await see()).versions.orders }, SESSION, version);
    const older = (await see()).versions.courses;
    await put("COURSES", { courses: [course("pD", 1, 120_000, null, 100_000), course("pD", null, null, null, 95_000), course("pD", 2, 110_000), course("pE", null, 90_000, null, 90_000)] });
    await expect(fill(older)).rejects.toMatchObject({ key: "collegeOffice.refuseYearChanged" });
    await expect(fill()).rejects.toMatchObject({ key: "collegeOffice.refuseProposalNoStructure" });
    const y27 = (await db.academicYear.create({ data: { schoolId: ids.college!, name: "2027–28", startDate: new Date("2027-06-01T00:00:00Z"), endDate: new Date("2028-05-31T00:00:00Z"), isCurrent: false }, select: { id: true } })).id;
    const structure = async (programme: string, yearOfStudy: number, tuition: number, published: boolean, academicYearId = y27) =>
      (await db.feeStructure.create({ data: { schoolId: ids.college!, academicYearId, name: `ZZ 27 ${programme} ${yearOfStudy}`, programmeId: ids[programme]!, yearOfStudy, category: "OPEN", approvalRef: "old", publishedAt: published ? NOW : null, instalments: { create: [{ schoolId: ids.college!, label: "Odd", dueDate: new Date("2027-07-15T00:00:00Z"), sortOrder: 0, lines: { create: [{ schoolId: ids.college!, headId: ids.tuition!, amountPaise: R(tuition) }, { schoolId: ids.college!, headId: ids.hostel!, amountPaise: R(50_000) }] } }] } }, select: { id: true } })).id;
    const first = await structure("pD", 1, 100_000, false);
    const second = await structure("pD", 2, 95_000, true);
    const third = await structure("pE", 3, 90_000.01, true);
    const other = await structure("pE", 1, 80_000, true, ids.y26!);
    const none = await structure("pC", 1, 80_000, true);
    expect((await see()).fill.map((s) => [s.structureId, s.nowPaise, s.willPaise])).toEqual(expect.arrayContaining([[first, null, R(100_000)], [second, null, R(95_000)], [third, null, R(90_000)]]));
    expect((await see()).fill).toHaveLength(3);
    const above = await told("principal", "collegeOffice.notifAboveApproved");
    expect(await fill()).toEqual({ year: SESSION, changed: 3, above: ["ZZ 27 pE 3"] });
    const row = (id: string) => db.feeStructure.findUniqueOrThrow({ where: { id }, select: { approvalRef: true, approvedPaise: true, approvedOn: true, publishedAt: true } });
    expect(await row(first)).toMatchObject({ approvalRef: "FRA/ORDER/27/9", approvedPaise: R(100_000), approvedOn: "2026-10-09", publishedAt: expect.any(Date) });
    expect(await row(second), "the row for every year").toMatchObject({ approvedPaise: R(95_000) });
    expect((await row(third)).publishedAt, "a published one stays so").not.toBeNull();
    for (const id of [other, none]) expect(await row(id)).toMatchObject({ approvalRef: "old", approvedPaise: null });
    expect(await told("principal", "collegeOffice.notifAboveApproved")).toBe(above + 1);
    expect(await fill()).toEqual({ year: SESSION, changed: 0, above: ["ZZ 27 pE 3"] });
    expect(await told("principal", "collegeOffice.notifAboveApproved")).toBe(above + 1);
  });

  it("two presses at once write one start and one fill", async () => {
    const start = await Promise.all([1, 2].map(async () => saveFeeProposal(await desk(), { part: "START", year: 2022 })));
    expect(start.map((r) => r.changed).sort()).toEqual([0, 1]);
    const { versions } = await see(2022);
    const ctx = await desk();
    const both = await Promise.allSettled([R(1), R(2)].map((WATER) => saveFeeProposal(ctx, { part: "LINES", year: 2022, version: versions.lines, lines: { WATER }, take: false })));
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("the form: a refusal stands at its box and keeps what was typed, and the page's rows come back whole", async () => {
    const { feeProposalAction } = await import("@/app/(app)/accounts/actions");
    await put("START", {}, 2023);
    const p = await see(2023);
    const f = form({ back: "/accounts/fee-proposal?year=2023", part: "COURSES", year: "2023", version: p.versions.courses, rows: "2", course_0: ids.pD!, study_0: "1", asked_0: "1,20,000", course_1: "", study_1: "1", asked_1: "5" });
    expect(await feeProposalAction(FORM_IDLE, f)).toMatchObject({ ok: false, field: "course_1", values: { asked_0: "1,20,000" } });
    f.set("asked_1", "");
    f.set("asked_0", "a lakh");
    expect(await feeProposalAction(FORM_IDLE, f)).toMatchObject({ ok: false, field: "asked_0" });
    f.set("asked_0", "20000000000");
    expect(await feeProposalAction(FORM_IDLE, f)).toMatchObject({ ok: false, field: "asked_0", message: expect.stringContaining("₹1,00,00,000") });
    f.set("asked_0", "1,20,000");
    expect(await feeProposalAction(FORM_IDLE, f)).toMatchObject({ ok: true });
    expect((await see(2023)).courses).toMatchObject([{ yearOfStudy: 1, askedPaise: R(120_000) }]);
    const n = form({ back: "/accounts/fee-proposal", part: "STUDENTS", year: "2023", version: p.versions.students, studentsYear: "2020", programmes: ids.pD!, [`n_${ids.pD}_CAP`]: "sixty" });
    expect(await feeProposalAction(FORM_IDLE, n)).toMatchObject({ ok: false, field: `n_${ids.pD}_CAP` });
    n.set(`n_${ids.pD}_CAP`, "60");
    expect(await feeProposalAction(FORM_IDLE, n)).toMatchObject({ ok: true });
    const l = form({ back: "/accounts/fee-proposal", part: "LINES", year: "2023", version: p.versions.lines, line_WATER: "500" });
    expect(await feeProposalAction(FORM_IDLE, l)).toMatchObject({ ok: true });
    const s = form({ back: "/accounts/fee-proposal", part: "SENT", year: "2023", version: p.versions.sent, sentOn: "2023-11-02", lateCause: "" });
    expect(await feeProposalAction(FORM_IDLE, s)).toMatchObject({ ok: false, field: "lateCause" });
    s.set("sentOn", "2022-10-20");
    expect(await feeProposalAction(FORM_IDLE, s)).toMatchObject({ ok: true });
    const paper = new File([Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n")], "zz-order.pdf", { type: "application/pdf" });
    const o = form({ back: "/accounts/fee-proposal", part: "ORDERS", year: "2023", version: p.versions.orders, finalOrderOn: "" });
    o.set("orderFileId", paper);
    expect(await feeProposalAction(FORM_IDLE, o)).toMatchObject({ ok: false, field: "finalOrderOn" });
    o.set("finalOrderOn", "2023-02-01");
    expect(await feeProposalAction(FORM_IDLE, o)).toMatchObject({ ok: true });
    expect((await see(2023)).orderFileId).toBeTruthy();
    // Of a session long past: the review's days are over, so the principal hears of the order alone.
    expect(await told("principal", "collegeOffice.notifFeeFinal")).toBeGreaterThanOrEqual(1);
  });

  it("the page: the desk types, the principal and the office read, the paper is a PDF that says it is not the form", async () => {
    const { default: Page } = await import("@/app/(app)/accounts/fee-proposal/page");
    const page = async (ctx: Promise<ActiveContext>, year = String(SESSION), students?: string) => {
      await ctx;
      return draw(Page({ searchParams: Promise.resolve({ year, students }) }));
    };
    const sent = await page(desk());
    expect(sent).toContain("Final order received");
    expect(sent).toContain('name="final_0"');
    expect(sent, "what was asked is closed").not.toContain('name="line_WATER"');
    expect(sent).toContain('data-testid="proposal-fill"');
    expect(sent).toContain("₹0.01 above");
    const open = await page(desk(), "2022", "2019");
    for (const name of ['name="line_WATER"', 'name="asked_0"', `name="n_${ids.pD}_TFWS"`, 'name="sentOn"']) expect(open).toContain(name);
    expect(open).not.toContain('name="finalOrderOn"');
    const missed = await page(desk(), "2026");
    expect(missed).toContain("reduces the last approved fee by 20 per cent");
    expect(missed).toContain("₹80,000");
    for (const [who, role] of [["principal", "PRINCIPAL"], ["admin", "ADMIN"]] as const) {
      const read = await page(as(who, role));
      expect(read).toContain('data-testid="proposal-courses"');
      expect(read).not.toContain('name="final_0"');
      expect(read.includes(t("collegeOffice.refuseProposalDesk"))).toBe(role === "ADMIN");
    }
    expect(await page(as("schooladmin", "ADMIN", "school"))).toContain(t("collegeOffice.notCollegeTitle"));
    const { feeProposalDocument } = await import("@/lib/fee-proposal-pdf");
    const doc = await feeProposalDocument(await principal(), SESSION);
    expect(doc.subtitle).toContain("was not checked");
    expect(JSON.stringify(doc.sections.at(-1))).toContain('["2021-22","ZZD · ZZ Programme D",60');
    await desk();
    const { GET } = await import("@/app/(app)/accounts/export/[report]/route");
    const file = await GET(new Request(`http://localhost/accounts/export/fee-proposal?year=${SESSION}`), { params: Promise.resolve({ report: "fee-proposal" }) });
    expect(file.status).toBe(200);
    expect(Buffer.from(await file.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("the doors, and who may not", async () => {
    const { GET, POST } = await import("@/app/api/v1/accounts/fee-proposals/route");
    await desk();
    const read = await GET(new Request(`http://localhost/api?year=${SESSION}`));
    expect(read.status).toBe(200);
    feeProposalSchema.parse(await read.json());
    expect((await POST(post({}))).status).toBe(422);
    await principal();
    expect((await GET(new Request("http://localhost/api"))).status).toBe(200);
    expect((await POST(post({ part: "START", year: 2020 }))).status).toBe(403);
    await as("teacher", "FACULTY");
    expect((await GET(new Request("http://localhost/api"))).status).toBe(403);
    // The college office while somebody holds the desk, a school, and the other college, which sees nothing of this one.
    await expect(saveFeeProposal(await admin(), { part: "START", year: 2020 })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalDesk" });
    await expect(as("schooladmin", "ADMIN", "school").then((ctx) => feeProposal(ctx))).rejects.toBeTruthy();
    const other = await feeProposal(await as("otheradmin", "ADMIN", "other"), SESSION);
    expect(other).toMatchObject({ stage: "NOT_STARTED", state: null, bound: false, dates: null, courses: [], canWrite: true });
    await expect(saveFeeProposal(await as("otheradmin", "ADMIN", "other"), { part: "START", year: SESSION })).rejects.toMatchObject({ key: "collegeOffice.refuseProposalState" });
  });

  it("another State's college follows its proposal with no last day, no cut and no cost sheet", async () => {
    await db.school.update({ where: { id: ids.other! }, data: { region: "Karnataka", streamsJson: JSON.stringify(["ENGINEERING"]) } });
    const there = () => as("otheradmin", "ADMIN", "other");
    for (const year of [2025, 2026]) await saveFeeProposal(await there(), { part: "START", year });
    expect(await feeProposal(await there(), 2026)).toMatchObject({ stage: "OPEN", state: "Karnataka", dates: null, missed: [] });
    const { versions } = await feeProposal(await there(), 2026);
    await saveFeeProposal(await there(), { part: "SENT", year: 2026, version: versions.sent, sentOn: "2026-03-20", applicationNumber: "KA/1", lateCause: "" });
    expect((await feeProposal(await there(), 2026)).stage).toBe("SENT");
    const { default: Page } = await import("@/app/(app)/accounts/fee-proposal/page");
    await there();
    const html = await draw(Page({ searchParams: Promise.resolve({ year: "2026" }) }));
    expect(html).toContain(t("collegeOffice.proposalOnlyFollowed"));
    expect(html).not.toContain('name="line_WATER"');
    expect(html).toContain('name="interim_0"');
  });

  it("the reminder: the desk and the office in the last fortnight while nothing is sent, the late day only once the first has passed, and nobody once it is sent", async () => {
    const run = (iso: string) => remindRegulatorDeadlines(new Date(iso), { schoolIds: [ids.college!] });
    const of = (who: string, key: string) => db.notification.count({ where: { userId: ids[who]!, titleKey: `operatorCollege.deadline.${key}` } });
    await run("2026-10-20T06:00:00Z");
    expect(await of("accounts", "FEE_PROPOSAL"), "sent: nobody is told").toBe(0);
    await db.feeProposal.updateMany({ where: { schoolId: ids.college!, year: SESSION }, data: { sentOn: null } });
    for (let i = 0; i < 2; i++) await run("2026-10-20T06:00:00Z");
    for (const who of ["accounts", "admin"]) expect(await of(who, "FEE_PROPOSAL")).toBe(1);
    expect(await of("principal", "FEE_PROPOSAL")).toBe(0);
    expect(await db.notification.findFirst({ where: { userId: ids.accounts!, titleKey: "operatorCollege.deadline.FEE_PROPOSAL" }, select: { bodyKey: true, url: true } })).toEqual({ bodyKey: "operatorCollege.remindBodyFeeProposal", url: "/accounts/fee-proposal" });
    expect(await of("accounts", "FEE_PROPOSAL_LATE")).toBe(0);
    // A notice that moved the last day to 10 November: until then nobody is told of the late one, on the page or by a notice.
    const notice = await db.regulatorNotice.create({ data: { code: "FEE_PROPOSAL", year: 2026, opensOn: "2026-10-01", closesOn: "2026-11-10", updatedByUserId: ids.accounts! }, select: { id: true } });
    try {
      expect(await at("2026-11-05T06:00:00Z", see)).toMatchObject({ stage: "FINAL", dates: { dueOn: "2026-11-10", lateOn: "2026-12-31" } });
      await run("2026-11-05T06:00:00Z");
      expect(await of("accounts", "FEE_PROPOSAL_LATE")).toBe(0);
    } finally {
      await db.regulatorNotice.deleteMany({ where: { id: notice.id } });
    }
    await run("2026-11-01T06:00:00Z");
    expect(await of("accounts", "FEE_PROPOSAL_LATE")).toBe(1);
    await db.auditLog.deleteMany({ where: { action: "superuser.regulator.remind", targetId: { startsWith: `${ids.college!}:` } } });
  });

  it("a fee above the order in a session that is not the current one is counted, shown with its year, and answered on the same page", async () => {
    const above = await db.feeStructure.findFirstOrThrow({ where: { schoolId: ids.college!, name: "ZZ 27 pE 3" }, select: { id: true } });
    const list = async () => listCollegeStructures(await principal());
    const waiting = (await list()).waitingInOtherYears;
    expect(waiting.map((s) => [s.id, s.yearName])).toEqual([[above.id, "2027–28"]]);
    expect((await list()).structures.some((s) => s.id === above.id)).toBe(false);
    const { default: Page } = await import("@/app/(app)/accounts/structures/page");
    const page = (order?: string) => draw(Page({ searchParams: Promise.resolve({ order }) }));
    await principal();
    const html = await page();
    expect(html).toContain(`value="${above.id}"`);
    expect(html).toContain("· 2027–28");
    await desk();
    expect(await page()).toContain(`/accounts/structures?order=${above.id}#fee-order`);
    expect(await page(above.id)).toContain(t("collegeOffice.orderSave"));
    const { GET } = await import("@/app/api/v1/accounts/fee-structures/route");
    expect((await (await GET()).json()).waitingInOtherYears).toHaveLength(1);
    const counted = await feesAboveWaiting(ids.college!);
    await allowAboveOrder(await principal(), above.id, { reason: "ZZ the revised order is awaited", version: waiting[0]!.approval.version });
    expect(await feesAboveWaiting(ids.college!)).toBe(counted - 1);
    expect((await list()).waitingInOtherYears).toEqual([]);
  });
});
