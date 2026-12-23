/**
 * PAYROLL, THE STORES AND THE READING ROOM, WHAT A READER SAW ON THE PAGES (December 2026), each by its number, at a
 * ZZ college and a ZZ school of this suite's own.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import type { PfPension, PurchaseRecordSave, SalaryComponentCode } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { formatDateKey, todayKey } from "@/lib/dates";
import { FORM_IDLE, type FormState } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { createAsset, recordPurchase } from "@/lib/inventory";
import { draftRun, editSlip, lockRun, payslipDocument, runView, savePayrollSettings, saveSalary, saveStructure } from "@/lib/payroll";
import { renderPayslipPdf } from "@/lib/payslip-pdf";
import { recordPurchaseAction } from "@/app/(app)/admin/inventory/actions";
import { editSlipAction, saveSalaryAction } from "@/app/(app)/admin/payroll/actions";
import { POST as purchasePost } from "@/app/api/v1/admin/inventory/purchases/route";
import AssetsPage from "@/app/(app)/admin/inventory/assets/page";
import PurchasesPage from "@/app/(app)/admin/inventory/purchases/page";
import RunPage from "@/app/(app)/admin/payroll/runs/[month]/page";
import SalariesPage from "@/app/(app)/admin/payroll/salaries/page";
import SettingsPage from "@/app/(app)/admin/payroll/settings/page";
import ReadingRoomPage from "@/app/(app)/library/reading-room/page";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
const TODAY = todayKey("Asia/Kolkata");
const dayAfter = (key: string, days: number) => new Date(Date.parse(`${key}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const rs = (rupees: number) => Math.round(rupees * 100);
const said = (key: string) => formatDateKey(key, { day: "numeric", month: "short", year: "numeric" }, "en");
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];
const LONG = 300_000;

async function as(who: string, role: string, school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  const session = await getSession();
  if (!session?.membershipId) throw new Error(`no session for ${who} as ${role}`);
  return session;
}
const office = () => as("admin", "ADMIN");
const formOf = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return form;
};
/** A page as text, its tags kept. */
async function html(page: (props: never) => Promise<React.ReactNode>, searchParams: Record<string, string> = {}, params: Record<string, string> = {}): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(React.Fragment, null, await page({ searchParams: Promise.resolve(searchParams), params: Promise.resolve(params) } as never)));
  let out = "";
  for await (const chunk of prelude) out += String(chunk);
  return out.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("<!-- -->", "");
}

async function person(who: string, role: string, school = "college", joined = "2024-06-01"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap Pay ${who}`, email: `zz-gap-wpay-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false }, select: { id: true } })).id;
  users.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE" }, select: { id: true } })).id;
  await db.staffRecord.create({ data: { schoolId: ids[school]!, membershipId: ids[`${who}M`]!, designation: who, birthdate: new Date("1990-01-01T00:00:00Z"), joinedOn: new Date(`${joined}T00:00:00Z`) } });
}
const pay = async (who: string, basic: number, pension: PfPension | null, from = "2026-01-01") =>
  void (await saveSalary(await office(), { membershipId: ids[`${who}M`]!, structureId: ids.structure!, effectiveFrom: from, basicPaise: rs(basic), overrides: {}, pfUan: "100900000001", pfPension: pension, esiNumber: "", pan: "", bankAccount: "", bankIfsc: "", bankName: "", paymentMode: "CASH" }));

beforeAll(async () => {
  const school = async (name: string, kind: string, modules: string[]) => {
    ids[name] = (await db.school.create({ data: { name: `ZZ Gap wpay ${name} ${STAMP}`, slug: `zz-gap-wpay-${name}-${STAMP}`, code: `ZZGWP${name.slice(0, 2).toUpperCase()}${STAMP}`, contactEmail: `zz-gap-wpay-${name}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[name]!);
    await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: ids[name]!, module })) });
  };
  await school("college", "COLLEGE", ["ACADEMICS", "PAYROLL", "INVENTORY", "LIBRARY"]);
  await school("school", "SCHOOL", ["INVENTORY"]);
  await person("admin", "ADMIN");
  await person("schoolAdmin", "ADMIN", "school");
  for (const who of ["Kale", "Pawar", "Low"]) await person(who, "TEACHER");
  await savePayrollSettings(await office(), { pfEnabled: true, pfOnFullBasic: false, esiEnabled: false, ptState: "NONE", employerName: "ZZ Gap Trust", pfEstablishmentCode: "", esiEmployerCode: "" });
  const part = (code: SalaryComponentCode) => ({ code, label: "", formula: "FIXED" as const, value: 0, notWages: false });
  ids.structure = (await saveStructure(await office(), { name: "ZZ With PF", components: [part("BASIC"), part("PF_EMPLOYEE"), part("PF_EMPLOYER")] })).id;
  await pay("Kale", 24_000, null);
  await pay("Kale", 27_000, "IN", "2026-11-16");
  await pay("Pawar", 46_673.34, "OUT");
  await pay("Low", 10_000, "IN");
}, LONG);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, LONG);

/* ------------------------------------------------------------------ the stores */

const bill = (over: Partial<PurchaseRecordSave> = {}): PurchaseRecordSave => ({ vendorId: null, vendorName: "ZZ Book House", dateKey: "2026-10-01", invoiceRef: "ZZ/1", location: "Library", lines: [{ itemCode: null, description: "ZZ Books", quantity: 1, unitPaise: rs(4_500) }], billFileId: null, note: "", ...over });
const asked = { key: "inventory.askSameBill", status: 409, field: "confirmed" };
const count = (school = "college") => db.purchaseRecord.count({ where: { schoolId: ids[school]! } });

describe("MON-6: one bill is recorded once, and not before its day", () => {
  it.each([["admin", "college"], ["schoolAdmin", "school"]])("refuses a bill dated after today at its field, and takes one of today (%s)", async (who, school) => {
    const ctx = await as(who, "ADMIN", school);
    await expect(recordPurchase(ctx, bill({ invoiceRef: "ZZ/late", dateKey: dayAfter(TODAY, 1) }))).rejects.toMatchObject({ key: "inventory.refuseBillFuture", status: 422, field: "dateKey" });
    await expect(recordPurchase(ctx, bill({ invoiceRef: "ZZ/today", dateKey: TODAY }))).resolves.toMatchObject({ dateKey: TODAY });
  });

  it.each([["admin", "college"], ["schoolAdmin", "school"]])("asks before the same number of the same vendor is recorded again, naming the earlier bill (%s)", async (who, school) => {
    const ctx = await as(who, "ADMIN", school);
    await recordPurchase(ctx, bill());
    const before = await count(school);
    await expect(recordPurchase(ctx, bill({ vendorName: "zz book HOUSE", invoiceRef: "zz/1", dateKey: "2026-11-05" }))).rejects.toMatchObject({ ...asked, vars: { ref: "ZZ/1", vendor: "ZZ Book House", date: "01/10/2026", amount: "₹4,500.00" } });
    expect(await count(school)).toBe(before);
    // Another vendor's number and another number of this one's are other bills.
    await recordPurchase(ctx, bill({ vendorName: "ZZ Other House" }));
    await recordPurchase(ctx, bill({ invoiceRef: "ZZ/2" }));
    await recordPurchase(ctx, bill({ confirmed: true }));
    expect(await count(school)).toBe(before + 3);
  });

  it("knows the vendor by the list too, whatever name stood on the bill, and reads _ and % as themselves", async () => {
    const ctx = await office();
    const vendorId = (await db.vendor.create({ data: { schoolId: ids.college!, name: "ZZ Listed" }, select: { id: true } })).id;
    await recordPurchase(ctx, bill({ vendorId, vendorName: "", invoiceRef: "ZZ-L_1" }));
    await db.vendor.update({ where: { id: vendorId }, data: { name: "ZZ Listed and Sons" } });
    await expect(recordPurchase(ctx, bill({ vendorId, vendorName: "", invoiceRef: "ZZ-L_1" }))).rejects.toMatchObject(asked);
    await expect(recordPurchase(ctx, bill({ vendorName: "ZZ Listed", invoiceRef: "ZZ-L_1" }))).rejects.toMatchObject(asked);
    await expect(recordPurchase(ctx, bill({ vendorId, vendorName: "", invoiceRef: "ZZ-LX1" }))).resolves.toMatchObject({ invoiceRef: "ZZ-LX1" });
  });

  it("two presses at once make one bill", async () => {
    const ctx = await office();
    const both = await Promise.allSettled([1, 2].map(() => recordPurchase(ctx, bill({ invoiceRef: "ZZ/both" }))));
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await db.purchaseRecord.count({ where: { schoolId: ids.college!, invoiceRef: "ZZ/both" } })).toBe(1);
  });

  it("the door asks the same way, and the question leaves the scan's upload unspent for the yes", async () => {
    await office();
    const fileId = `${crypto.randomUUID()}.pdf`;
    await db.uploadTicket.create({ data: { fileId, userId: ids.admin!, mime: "application/pdf", size: 1000 } });
    const send = (body: unknown) => purchasePost(new Request("http://localhost/api/v1/admin/inventory/purchases", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    const first = await send(bill({ billFileId: fileId }));
    expect(first.status).toBe(409);
    expect(((await first.json()) as { issues: Record<string, string> }).issues.confirmed).toContain("ZZ/1");
    const yes = await send(bill({ billFileId: fileId, confirmed: true }));
    expect(yes.status).toBe(200);
    expect(await yes.json()).toMatchObject({ billFileId: fileId });
  });

  it("the form keeps what was typed, says a line's fault at the line, and takes the yes only for the bill it was asked about", async () => {
    await office();
    const typed = { vendorId: "", vendorName: "ZZ Book House", dateKey: "2026-10-01", invoiceRef: "ZZ/1", location: "Library", code0: "", desc0: "", qty0: "", code3: "", desc3: "ZZ Books", qty3: "1", unit3: "4500", note: "ZZ kept" };
    const answer = await recordPurchaseAction(FORM_IDLE, formOf(typed));
    expect(answer).toMatchObject({ ok: false, field: "confirmed", values: { note: "ZZ kept", desc3: "ZZ Books" } });
    expect(answer.message).toContain("01/10/2026, ₹4,500.00");
    expect(await recordPurchaseAction(FORM_IDLE, formOf({ ...typed, dateKey: dayAfter(TODAY, 1) }))).toMatchObject({ ok: false, field: "dateKey" });
    expect(await recordPurchaseAction(FORM_IDLE, formOf({ ...typed, invoiceRef: "ZZ/3", qty3: "0" }))).toMatchObject({ ok: false, field: "qty3" });
    expect(await recordPurchaseAction(FORM_IDLE, formOf({ ...typed, invoiceRef: "ZZ/3", unit3: "abc" }))).toMatchObject({ ok: false, field: "unit3" });
    const yes = "|ZZ Book House|ZZ/1";
    expect(await recordPurchaseAction(FORM_IDLE, formOf({ ...typed, invoiceRef: "ZZ/2", confirmed: yes }))).toMatchObject({ ok: false, field: "confirmed" });
    expect(await recordPurchaseAction(FORM_IDLE, formOf({ ...typed, confirmed: yes }))).toMatchObject({ ok: true, message: t("inventory.purchaseSaved") });
    expect(await html(PurchasesPage as never)).toContain('name="invoiceRef"');
  });
});

describe("MON-6: the yes on the page", () => {
  let dom: Dom;
  beforeAll(async () => {
    dom = await setUpDom("http://localhost:3000/admin/inventory/purchases");
  });
  afterAll(async () => {
    await dom.unmountAll();
    dom.window.close();
    vi.unstubAllGlobals();
    (globalThis as { React?: typeof React }).React = React;
  });

  it("is offered only once the form was answered with the question, unticked, for that vendor and number", async () => {
    const { ActionForm } = await import("@/components/ui/action-form");
    const { SameBillConfirm } = await import("@/components/inventory/same-bill-confirm");
    const action = async (_: FormState, form: FormData): Promise<FormState> => ({ ok: false, message: "ZZ asked", field: "confirmed", values: { vendorId: "", vendorName: "ZZ V", invoiceRef: String(form.get("invoiceRef")) } });
    const h = dom.React.createElement;
    const { host } = await dom.mount(h(ActionForm, { action, children: [h("input", { key: "r", name: "invoiceRef", defaultValue: "ZZ/1" }), h(SameBillConfirm, { key: "c" })] }));
    const box = () => host.querySelector<HTMLInputElement>('input[name="confirmed"]');
    const submit = () => dom.act(async () => void host.querySelector("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
    expect(box()).toBeNull();
    await submit();
    expect([box()!.value, box()!.checked]).toEqual(["|ZZ V|ZZ/1", false]);
    await dom.click(box());
    host.querySelector<HTMLInputElement>('input[name="invoiceRef"]')!.value = "ZZ/2";
    await submit();
    expect([box()!.value, box()!.checked]).toEqual(["|ZZ V|ZZ/2", false]);
  });
});

describe("MON-17: the asset register's figures", () => {
  it("are said to be the found assets' own while something is looked for, and the register's otherwise", async () => {
    await createAsset(await office(), { tagNumber: "ZZ-W-1", name: "ZZ Projector", itemCode: null, categoryId: null, purchaseDateKey: null, costPaise: rs(1_000), vendorId: null, warrantyUntilKey: null, location: "Library", custodianMembershipId: null, method: "NONE", depreciationRateBp: null, condition: "GOOD", note: "" });
    const [school, t] = [translator("en"), translator("en", "COLLEGE")];
    const whole = t("inventory.assetsBody", { cost: "₹1,000", book: "₹1,000" });
    const found = (sum: string) => t("inventory.assetsFoundBody", { cost: sum, book: sum });
    expect(await html(AssetsPage as never)).toContain(whole);
    for (const [asked, sum] of [[{ q: "zzzz" }, "₹0"], [{ q: "projector" }, "₹1,000"], [{ status: "REPAIR" }, "₹0"]] as const) {
      const page = await html(AssetsPage as never, asked);
      expect(page).toContain(found(sum));
      expect(page).not.toContain(whole.split(".")[0]);
      expect(page).not.toContain(school("inventory.assetsBody", { cost: "", book: "" }).split(".")[0]);
    }
  });
});

/* ------------------------------------------------------------------ the reading room */

describe("MON-16: a visit never signed out on an earlier day", () => {
  it("shows no minutes, while one open today counts on", async () => {
    await office();
    const earlier = dayAfter(TODAY, -1);
    await db.readingRoomVisit.create({ data: { schoolId: ids.college!, membershipId: ids.LowM!, dayKey: earlier, inAt: new Date(`${earlier}T05:00:00Z`), inByUserId: ids.admin! } });
    await db.readingRoomVisit.create({ data: { schoolId: ids.college!, membershipId: ids.LowM!, dayKey: TODAY, inAt: new Date(), inByUserId: ids.admin! } });
    /** The cells of the only visit's row: reader, in, out, minutes. */
    const minutes = async (day: string) => (await html(ReadingRoomPage as never, { day })).split("<tbody")[1]!.split("<td")[4]!.replace(/^[^>]*>/, "").split("<")[0];
    expect(await minutes(earlier)).toBe("—");
    expect(await minutes(TODAY)).toMatch(/^\d+$/);
  });
});

/* ------------------------------------------------------------------ payroll */

describe("payroll", () => {
  const run = (month: string) => html(RunPage as never, {}, { month });

  it("MON-14: the advice on separate files stands only where there are separate files", async () => {
    for (const [month, from, to] of [["2026-10", "2026-08", "2026-09"], ["2026-11", "2026-10", "2026-10"]] as const) {
      await draftRun(await office(), month);
      await editSlip(await office(), month, ids.LowM!, { arrearsPaise: rs(2_000), arrearsPfPaise: rs(2_000), arrearsFromMonth: from, arrearsToMonth: to });
      if (month === "2026-10") await lockRun(await office(), month);
    }
    const two = await run("2026-10");
    expect(two).toContain("arrearsOf=2026-08");
    expect(two).toContain(t("payroll.arrearsFilesHint"));
    // The later month is locked by the last case; the choice of sentence is read there.
  }, LONG);

  it("MON-7: a refused slip comes back with what was typed, its field named, and nothing written", async () => {
    await office();
    const typed = { month: "2026-11", membershipId: ids.LowM!, arrears: "2000", arrearsPf: "2000", arrearsFrom: "2026-10", arrearsTo: "2026-10", tds: "", lopDays: "", notes: "ZZ kept" };
    const answer = async (over: Record<string, string>) => editSlipAction(FORM_IDLE, formOf({ ...typed, ...over }));
    expect(await answer({ arrearsPf: "3000" })).toMatchObject({ ok: false, field: "arrearsPf", message: t("payroll.refuseArrearsPart"), values: { arrears: "2000", arrearsPf: "3000", notes: "ZZ kept" } });
    expect(await answer({ arrearsFrom: "", arrearsTo: "" })).toMatchObject({ ok: false, field: "arrearsFrom", message: t("payroll.refuseArrearsMonths") });
    expect(await answer({ arrears: "", arrearsPf: "1500" })).toMatchObject({ ok: false, field: "arrears", message: t("payroll.refuseArrearsNone") });
    for (const [name, value] of [["arrears", "abc"], ["arrearsPf", "abc"], ["tds", "abc"], ["lopDays", "abc"], ["lopDays", "31"]] as const) expect(await answer({ [name]: value })).toMatchObject({ ok: false, field: name });
    expect((await db.payslip.findFirstOrThrow({ where: { membershipId: ids.LowM!, run: { month: "2026-11" } }, select: { notes: true } })).notes).toBe("");
    expect(await answer({})).toMatchObject({ ok: true, message: t("payroll.slipSaved") });
    // The same people as before may write it.
    await as("Low", "TEACHER");
    expect(await answer({ notes: "ZZ not mine" })).toMatchObject({ ok: false });
    expect((await db.payslip.findFirstOrThrow({ where: { membershipId: ids.LowM!, run: { month: "2026-11" } }, select: { notes: true } })).notes).toBe("ZZ kept");
  }, LONG);

  const salary = (over: Record<string, string>) => formOf({ membershipId: ids.KaleM!, structureId: ids.structure!, effectiveFrom: "2026-11-16", basic: "27000", pfUan: "100900000001", pfPension: "IN", ptNotDue: "no", esiNumber: "", pan: "", bankAccount: "", bankIfsc: "", bankName: "", upiId: "", paymentMode: "CASH", ...over });
  it("MON-7: so does a refused salary", async () => {
    await office();
    for (const [name, value] of [["pfUan", "12"], ["esiNumber", "1"], ["pan", "ZZ"], ["basic", ""], ["basic", "abc"], ["effectiveFrom", ""]] as const) {
      expect(await saveSalaryAction(FORM_IDLE, salary({ bankName: "ZZ Bank", [name]: value }))).toMatchObject({ ok: false, field: name, values: { bankName: "ZZ Bank", [name]: value } });
    }
  }, LONG);

  it("MON-12: the slip names the salary that lacks the pension answer, and the salaries page puts the answer there", async () => {
    const kale = async () => (await runView(await office(), "2026-11")).slips!.find((s) => s.membershipId === ids.KaleM)!;
    expect(await kale()).toMatchObject({ warnings: ["PENSION_UNSAID"], pensionUnsaidFrom: ["2026-01-01"] });
    expect(await run("2026-11")).toContain(t("payroll.warnPENSION_UNSAID", { from: said("2026-01-01") }));
    // The tick stands on the one salary form it is about.
    expect((await html(SalariesPage as never)).split('name="pfPensionEarlier"')).toHaveLength(2);
    const pension = () => db.staffSalary.findMany({ where: { membershipId: ids.KaleM! }, orderBy: { effectiveFromKey: "asc" }, select: { effectiveFromKey: true, basicPaise: true, pfPension: true } });
    expect(await saveSalaryAction(FORM_IDLE, salary({}))).toMatchObject({ ok: true });
    expect((await pension())[0]!.pfPension).toBeNull();
    expect(await saveSalaryAction(FORM_IDLE, salary({ pfPension: "", pfPensionEarlier: "on" }))).toMatchObject({ ok: false, field: "pfPension" });
    expect(await saveSalaryAction(FORM_IDLE, salary({ pfPensionEarlier: "on" }))).toMatchObject({ ok: true });
    expect(await pension()).toEqual([
      { effectiveFromKey: "2026-01-01", basicPaise: rs(24_000), pfPension: "IN" },
      { effectiveFromKey: "2026-11-16", basicPaise: rs(27_000), pfPension: "IN" },
    ]);
    // An answer once given is not written over.
    expect(await saveSalaryAction(FORM_IDLE, salary({ pfPension: "OUT", pfPensionEarlier: "on" }))).toMatchObject({ ok: true });
    expect((await pension()).map((p) => p.pfPension)).toEqual(["IN", "OUT"]);
    expect(await saveSalaryAction(FORM_IDLE, salary({}))).toMatchObject({ ok: true });
    await draftRun(await office(), "2026-11");
    expect((await kale()).warnings).toEqual([]);
    await office();
    expect(await html(SalariesPage as never)).not.toContain('name="pfPensionEarlier"');
  }, LONG);

  it("MON-13, MON-14: with no pension share the slip says where the whole share goes; one month of arrears brings no advice on several files", async () => {
    await lockRun(await office(), "2026-11");
    const page = await run("2026-11");
    expect(page).toContain(t("payroll.pfOnEmployerOwn", { wages: "₹25,000.00" }));
    expect(page).not.toContain("₹0.00 of it to the pension scheme");
    expect(page).toContain("of it to the pension scheme, on");
    expect(page).toContain("export/pf-arrears");
    expect(page).not.toContain("arrearsOf=");
    expect(page).toContain(t("payroll.arrearsFileHint"));
    expect(page).not.toContain("Filing each earlier month by itself");
  }, LONG);

  it("MON-15: the payslip's words carry the paise, in its three languages, and whole rupees read as before", async () => {
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const document = await payslipDocument(await office(), "2026-11", ids.PawarM!);
    expect(document.slip.netPaise).toBe(4_367_334);
    const text = async (netPaise: number, locale: "en" | "hi" | "mr") => {
      const pdf = await getDocument({ data: new Uint8Array(await renderPayslipPdf({ ...document, locale, slip: { ...document.slip, netPaise } })), verbosity: 0 }).promise;
      return (await (await pdf.getPage(1)).getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ").replace(/\s+/g, " ");
    };
    expect(await text(4_367_334, "en")).toContain("Rupees forty-three thousand six hundred and seventy-three and thirty-four paise only");
    expect(await text(4_367_301, "en")).toContain("seventy-three and one paisa only");
    expect(await text(4_367_300, "en")).toContain("Rupees forty-three thousand six hundred and seventy-three only");
    // Devanagari is drawn as shaped glyphs, which come back out of a PDF in pieces: that the words are there is enough.
    for (const locale of ["hi", "mr"] as const) expect((await text(4_367_334, locale)).length).toBeGreaterThan((await text(4_367_300, locale)).length);
  }, LONG);

  it("MON-22: the statutory settings write their days as the other pages do", async () => {
    await office();
    const page = await html(SettingsPage as never);
    expect(page).toContain(`from ${said("2026-09-17")}`);
    expect(page).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});
