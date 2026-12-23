/**
 * WHAT A READER SAW WRONG ON THE ADMISSION DESK (walk of the pages, December 2026): an amount that is no number was taken
 * as the fee, a refused line of the allotment list was counted and not named, a refund allowed or paid was said in the
 * wrong words or not at all, and two previews counted or headed what they showed wrongly.
 *
 * One scratch ZZ college of this suite's own, removed in afterAll by the ids collected here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import type { PlacingResult, RefundRules } from "@edulink/contracts";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies } from "./stubs/next-headers";
import * as admissions from "@/lib/college-admissions";
import { askRefundException, decideRefundException } from "@/lib/head-approvals";
import { placeStudents } from "@/lib/college-placing";
import { formatPaise } from "@edulink/i18n";
import { dictionaryFor, translator } from "@/lib/i18n/dictionary";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider, loadDictionary } from "@/lib/i18n/provider";
import { ToastProvider } from "@/components/ui/toast";
import AdmissionsPage from "@/app/(app)/admin/college-admissions/page";
import ApplicationPage from "@/app/(app)/admin/college-admissions/[applicationId]/page";
import * as actions from "@/app/(app)/accounts/actions";
import { FORM_IDLE, type FormState } from "@/lib/form-state";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";

vi.mock("next/cache", async (actual) => ({ ...(await actual<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("@/lib/navigation", async (actual) => ({ ...(await actual<Record<string, unknown>>()), useRouter: () => ({ refresh: () => undefined, push: () => undefined }) }));
const { placing } = vi.hoisted(() => ({ placing: { answers: [] as unknown[] } }));
vi.mock("@/app/(app)/admin/academics/placing/actions", () => ({ placeStudentsAction: async () => placing.answers.shift(), placingSheetAction: async () => placing.answers.shift() }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const ids: Record<string, string> = {};
const users: string[] = [];
const T = translator("en");
const money = (rupees: number) => formatPaise(rupees * 100, "en");
let n = 0;

const ROLE = { admin: "ADMIN", accounts: "ACCOUNTS", principal: "PRINCIPAL" } as const;
type Who = keyof typeof ROLE;
const as = (who: Who = "admin"): ActiveContext => ({
  sessionId: "zz-gap-wadmit",
  membershipId: ids[`${who}M`]!,
  schoolId: ids.college!,
  role: ROLE[who],
  user: {
    id: ids[who]!, name: "ZZ Gap wadmit office", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
    prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null },
  },
});

async function signIn(who: Who): Promise<void> {
  __resetCookies();
  await createSession(ids[who]!, { schoolId: ids.college!, role: ROLE[who] });
}
async function drawn(page: () => Promise<React.ReactNode>, who: Who, locale: "en" | "hi" = "en"): Promise<string> {
  await signIn(who);
  const tree = await page();
  __resetCookies();
  return renderToStaticMarkup(React.createElement(I18nProvider, { locale, href: dictionaryAsset(locale).href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, tree))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
}
const roundPage = (roundId: string, who: Who = "admin") => drawn(() => AdmissionsPage({ searchParams: Promise.resolve({ round: roundId }) }), who);
const seatPage = (applicationId: string, who: Who = "admin") => drawn(() => ApplicationPage({ params: Promise.resolve({ applicationId }), searchParams: Promise.resolve({}) }), who);
function formOf(fields: Record<string, string>): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries({ back: "/admin/college-admissions", ...fields })) form.append(k, v);
  return form;
}
async function sent(action: (previous: FormState, form: FormData) => Promise<FormState>, fields: Record<string, string>, who: Who = "admin"): Promise<FormState> {
  await signIn(who);
  const answer = await action(FORM_IDLE, formOf(fields));
  __resetCookies();
  return answer;
}

async function round(kind: "MERIT" | "CAP_1" = "MERIT", refundRules?: RefundRules): Promise<string> {
  n += 1;
  return (await admissions.saveRound(as(), { programmeId: ids.bsc!, intakeYear: 2031, kind, name: `ZZ Gap wadmit ${n} ${STAMP}`, opensOn: "2026-06-01", closesOn: "2030-05-31", seats: {}, ...(refundRules ? { refundRules } : {}) })).id;
}
/** An offered seat whose fee of Rs 30,000 is due, and paid where `data` says so. */
async function seat(roundId: string, data: Record<string, unknown> = {}): Promise<string> {
  n += 1;
  return (await db.collegeApplication.create({ data: { schoolId: ids.college!, roundId, programmeId: ids.bsc!, number: 1000 + n, applicantName: `ZZ ${n} Gap Wadmit`, category: "OPEN", quota: "INSTITUTE", status: "FEE_DUE", birthdate: new Date("2006-05-20T00:00:00Z"), admissionFeePaise: 3_000_000, ...data } as never, select: { id: true } })).id;
}
const PAID = { admissionFeePaidAt: new Date("2026-06-20T00:00:00Z"), admissionFeeMethod: "BANK", admissionFeeRef: "ZZUTR" };
async function student(programmeSeat: boolean, enrolled = false): Promise<string> {
  n += 1;
  const user = (await db.user.create({ data: { name: `ZZ Gap Wadmit Student ${n}`, email: `zz-gap-wadmit-s${n}-${STAMP}@test.invalid`, prefs: "{}", birthdate: new Date("2006-01-01T00:00:00Z") }, select: { id: true } })).id;
  users.push(user);
  const m = (await db.membership.create({ data: { userId: user, schoolId: ids.college!, role: "STUDENT", status: "ACTIVE", studentCode: `ZZGW${n}X${SUFFIX}` }, select: { id: true } })).id;
  if (programmeSeat) await db.studentProgramme.create({ data: { schoolId: ids.college!, studentMembershipId: m, programmeId: ids.bsc!, schemeId: ids.scheme!, entryYear: 2025, yearOfStudy: 2, semester: 3 } });
  if (enrolled) await db.programmeEnrolment.create({ data: { schoolId: ids.college!, studentMembershipId: m, programmeId: ids.bsc!, yearOfEntry: 2025, category: "OBC", quota: "CAP" } });
  return m;
}

beforeAll(async () => {
  ids.college = (await db.school.create({ data: { name: `ZZ Gap wadmit ${STAMP}`, slug: `zz-gap-wadmit-${STAMP}`, code: `ZWA${SUFFIX}`, contactEmail: `zz-gap-wadmit-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", region: "Maharashtra", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ADMISSIONS", "ACADEMICS", "FEES", "TRANSPORT"].map((module) => ({ schoolId: ids.college!, module })) });
  for (const who of Object.keys(ROLE) as Who[]) {
    ids[who] = (await db.user.create({ data: { name: `ZZ Gap wadmit ${who}`, email: `zz-gap-wadmit-${who}-${STAMP}@test.invalid`, prefs: "{}" }, select: { id: true } })).id;
    users.push(ids[who]!);
    ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids.college!, role: ROLE[who], status: "ACTIVE" }, select: { id: true } })).id;
  }
  ids.year = (await db.academicYear.create({ data: { schoolId: ids.college!, name: "2026-27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  const dept = await db.department.create({ data: { schoolId: ids.college!, code: `ZW${SUFFIX}`, name: "ZZ Gap Department" }, select: { id: true } });
  for (const [key, code] of [["bsc", "ZWBSC"], ["ba", "ZWBAR"]] as const) ids[key] = (await db.programme.create({ data: { schoolId: ids.college!, departmentId: dept.id, code, name: `ZZ Gap ${code}`, level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } })).id;
  ids.scheme = (await db.scheme.create({ data: { schoolId: ids.college!, programmeId: ids.bsc!, name: "ZZ scheme", effectiveYear: 2025 }, select: { id: true } })).id;
  ids.head = (await db.feeHead.create({ data: { schoolId: ids.college!, name: "ZZ Tuition", code: "TUI", kind: "TUITION" }, select: { id: true } })).id;
  ids.lab = (await db.feeHead.create({ data: { schoolId: ids.college!, name: "ZZ Laboratory", code: "LAB", kind: "OTHER" }, select: { id: true } })).id;
});

afterAll(async () => {
  __resetCookies();
  if (users.length) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
  }
  if (ids.college) {
    await db.auditLog.deleteMany({ where: { schoolId: ids.college } });
    await db.school.deleteMany({ where: { id: ids.college } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("OFF-2: an amount that is no number is refused at its field", () => {
  it.each(["abc", "-5", "30,000 only", ""])("the admission fee typed as '%s' is not recorded", async (amount) => {
    const app = await seat(await round());
    expect(await sent(actions.admissionFeeAction, { applicationId: app, amount, method: "BANK", reference: "ZZUTR1" }, "accounts")).toMatchObject({ ok: false, field: "amount" });
    expect(await db.collegeApplication.findUniqueOrThrow({ where: { id: app }, select: { admissionFeePaidAt: true, admissionFeePaise: true } })).toEqual({ admissionFeePaidAt: null, admissionFeePaise: 3_000_000 });
  });

  it("less than a rupee is no valid amount, and nobody is told a least figure in paise", async () => {
    const app = await seat(await round());
    for (const amount of ["0", "0.50"]) expect(await sent(actions.admissionFeeAction, { applicationId: app, amount, method: "CASH", reference: "ZZUTR1" }, "accounts"), amount).toMatchObject({ ok: false, field: "amount", message: T("fees.refuseAmount") });
  });

  it("the library itself takes no amount that is not a number, and the amount asked is still recorded", async () => {
    const app = await seat(await round());
    await expect(admissions.recordAdmissionFee(as("accounts"), app, { amountPaise: Number.NaN, method: "BANK", reference: "ZZUTR" })).rejects.toMatchObject({ key: "fees.refuseAmount" });
    expect(await sent(actions.admissionFeeAction, { applicationId: app, amount: "30,000", method: "BANK", reference: "ZZUTR1" }, "accounts")).toMatchObject({ ok: true });
    expect((await admissions.getApplication(as(), app)).admissionFeePaidAt).not.toBeNull();
  });

  it("a fee structure with one amount that cannot be read is refused, not published without that amount", async () => {
    const fields = { programmeId: ids.bsc!, yearOfStudy: "1", category: "OPEN", approvalRef: "ZZ/1", name: "ZZ Gap wadmit structure", term1Label: "Odd", term1Due: "2026-07-15", [`term1_${ids.head}`]: "20000", [`term1_${ids.lab}`]: "5000 rs" };
    await signIn("accounts");
    const form = formOf(fields);
    form.append("headId", ids.head!);
    form.append("headId", ids.lab!);
    expect(await actions.structureAction(FORM_IDLE, form)).toMatchObject({ ok: false, field: `term1_${ids.lab}` });
    expect(await db.feeStructure.count({ where: { schoolId: ids.college! } })).toBe(0);
  });

  it("a bus route's fee that cannot be read is refused, and the fee stays; left empty it is none, as before", async () => {
    const route = await db.transportRoute.create({ data: { schoolId: ids.college!, name: "ZZ Route", feePerTermPaise: 500_000 }, select: { id: true } });
    const feeNow = async () => (await db.transportRoute.findUniqueOrThrow({ where: { id: route.id }, select: { feePerTermPaise: true } })).feePerTermPaise;
    expect(await sent(actions.routeCollegeAction, { routeId: route.id, kind: "FIXED", fee: "six thousand" })).toMatchObject({ ok: false, field: "fee" });
    expect(await feeNow()).toBe(500_000);
    expect(await sent(actions.routeCollegeAction, { routeId: route.id, kind: "FIXED", fee: "" })).toMatchObject({ ok: true });
    expect(await feeNow()).toBe(0);
  });
});

const GOOD = `1,EN${SUFFIX}01,ZZ Asha Good,F,OPEN,GOPENS,ZWBSC,11`;
const LIST = [
  GOOD,
  `2,,ZZ Bela NoId,F,OPEN,GOPENS,ZWBSC,12`,
  `3,EN${SUFFIX}03,,F,OPEN,GOPENS,ZWBSC,13`,
  `4,EN${SUFFIX}04,ZZ Dina Category,F,PURPLE,,ZWBSC,14`,
  `5,EN${SUFFIX}05,ZZ Esha Elsewhere,F,OPEN,GOPENS,ZWBAR,15`,
  `6,EN${SUFFIX}01,ZZ Asha Again,F,OPEN,GOPENS,ZWBSC,11`,
].join("\n");
const REASONS = ["The CET application id is missing or is not a valid one.", "The name is missing.", "The category is not one the CET Cell uses.", "The choice code is another programme's, not this round's.", "The same application id is on an earlier line."];

describe("OFF-3, OFF-21: the allotment list", () => {
  it("each refused line is named with its reason; the line mended and sent again adds that line alone", async () => {
    const r = await round("CAP_1");
    const answer = await sent(actions.importAllotmentsAction, { roundId: r, text: LIST });
    expect(answer).toMatchObject({ ok: true, message: "Added: 1. Already there: 0. Refused: 5." });
    REASONS.forEach((reason, i) => expect(answer.note).toMatch(new RegExp(`Line ${i + 2} \\([^)]*\\): ${reason.replace(/[.]/g, "\\.")}`)));
    expect(answer.note).toContain("ZZ Bela NoId");
    // The form is not started clean, so the text is there to be mended.
    expect(answer.n).toBe(FORM_IDLE.n);
    const again = await sent(actions.importAllotmentsAction, { roundId: r, text: `${GOOD}\n2,EN${SUFFIX}02,ZZ Bela NoId,F,OPEN,GOPENS,ZWBSC,12` });
    expect(again).toMatchObject({ ok: true, message: "Added: 1. Already there: 1. Refused: 0.", n: 1 });
    expect(again.note).toBeUndefined();
    expect(await db.capAllotment.count({ where: { roundId: r } })).toBe(2);
  });

  it("a long list of refused lines says how many it left out", async () => {
    const r = await round("CAP_1");
    const answer = await sent(actions.importAllotmentsAction, { roundId: r, text: Array.from({ length: 25 }, (_, i) => `${i + 1},,ZZ Nobody ${i + 1},F,OPEN,,ZWBSC,1`).join("\n") });
    expect(answer.note!.match(/^Line \d+/gm)).toHaveLength(20);
    expect(answer.note).toContain(T("collegeOffice.placingAndMore", { n: 5 }));
  });

  it("the hint names the columns in words, and a heading row in those words or in the inner names is left out", async () => {
    const html = await roundPage(await round("CAP_1"));
    expect(html).toContain("Sr. No., CET application id, Name, Gender, Category, Seat type, Choice code, Merit number");
    expect(html).not.toContain("srNo");
    const heads = [
      "srNo,applicationId,name,gender,category,seatType,choiceCode,meritNo",
      ...(["en", "hi", "mr"] as const).map((l) => {
        const t = translator(l);
        return [t("collegeOffice.registerSerial"), t("collegeOffice.colCetId"), t("collegeOffice.registerName"), t("collegeOffice.registerGender"), t("collegeOffice.colCategory"), "x", "x", t("collegeOffice.colMerit")].join(",");
      }),
    ];
    for (const head of heads) expect(await admissions.importAllotments(as(), await round("CAP_1"), `${head}\n${GOOD}`), head).toMatchObject({ added: 1, refused: [] });
  });

  it("a first row with no application id is a refused line and not a heading row", async () => {
    expect(await admissions.importAllotments(as(), await round("CAP_1"), `1,,ZZ First NoId,F,OPEN,GOPENS,ZWBSC,12\n${GOOD}`)).toMatchObject({ added: 1, refused: [{ line: 1, reason: "applicationId" }] });
  });
});

describe("OFF-22, OFF-23: a wrong day is said at its own field", () => {
  it("a round that closes before it opens names the day, under the closing day, on both forms", async () => {
    const said = "The round cannot close before it opens: choose a closing day on 10/06/2026 or later.";
    expect(await sent(actions.saveRoundAction, { intakeYear: "2031", kind: "MERIT", name: "ZZ Gap backwards", opensOn: "2026-06-10", closesOn: "2026-06-01" })).toMatchObject({ ok: false, field: "closesOn", message: said });
    expect(await sent(actions.saveRoundDatesAction, { roundId: await round(), opensOn: "2026-06-10", closesOn: "2026-06-01" })).toMatchObject({ ok: false, field: "closesOn", message: said });
  });

  it("a typed application's date of birth, in the future or before 1900, is refused at the date of birth, and on its own page too", async () => {
    const typed = { roundId: await round(), programmeId: ids.bsc!, applicantName: "ZZ Gap Future", socialCategory: "GENERAL", seatKind: "OPEN", gender: "F" };
    for (const birthdateKey of ["2040-01-01", "1890-01-01"]) {
      expect(await sent(actions.createApplicationAction, { ...typed, birthdateKey }), birthdateKey).toMatchObject({ ok: false, field: "birthdateKey" });
      expect(await sent(actions.applicationBirthdateAction, { applicationId: await seat(typed.roundId), birthdateKey }), birthdateKey).toMatchObject({ ok: false, field: "birthdateKey" });
    }
  });
});

const UGC: RefundRules = { rule: "UGC_2024", lastDateKey: "2030-08-31", wholeUntilKey: "2020-07-31", flatUntilKey: "2030-08-20" };

describe("OFF-4, OFF-14 to OFF-17: the application's own page", () => {
  it("an admitted application gives the student code: the office's leads to the record, the accounts desk's to the account", async () => {
    const m = await student(true);
    const { studentCode } = await db.membership.findUniqueOrThrow({ where: { id: m }, select: { studentCode: true } });
    const app = await seat(await round("MERIT", UGC), { ...PAID, status: "ADMITTED", admittedMembershipId: m, admittedAt: new Date() });
    const office = await seatPage(app);
    expect(office).toMatch(new RegExp(`href="/admin/records/${m}"[^>]*>${studentCode}<`));
    expect(office).toContain(`text-ok">${T("collegeOffice.admittedOn")}<`);
    expect(await seatPage(app, "accounts")).toMatch(new RegExp(`href="/accounts/students\\?student=${m}"[^>]*>${studentCode}<`));
  });

  it("an admission cancelled or refunded since is not said to be admitted in green", async () => {
    const r = await round("MERIT", UGC);
    for (const status of ["CANCELLED", "REFUNDED"]) {
      const app = await seat(r, { ...PAID, status, admittedMembershipId: await student(true), admittedAt: new Date(), cancelledAt: new Date(), refundPaise: 0, refundSlab: "NONE" });
      expect(await seatPage(app), status).not.toContain(`text-ok">${T("collegeOffice.admittedOn")}<`);
    }
  });

  it("a refund the principal approved outside the rule is not said in the rule's words, before it is paid or after; paid, the page gives the amount, the day and the reference", async () => {
    const app = await seat(await round("MERIT", UGC), PAID);
    const slab = T("collegeOffice.slabUGC_LESS_1000");
    await admissions.cancelAdmission(as(), app, { reason: "ZZ another college" });
    expect(await seatPage(app)).toContain(T("collegeOffice.refundLine", { amount: money(29_000), slab }));
    await askRefundException(as(), app, { refundPaise: 3_000_000, reason: "ZZ the college closed the course" });
    await decideRefundException(as("principal"), app, { approve: true, note: "" });
    const allowed = await seatPage(app);
    expect(allowed).toContain(`Refund allowed: ${money(30_000)}, as the principal approved instead of what the rule gives.`);
    expect(allowed).not.toContain(slab);
    expect(await sent(actions.refundAction, { applicationId: app, reference: "ZZBANK77" }, "accounts")).toMatchObject({ ok: true });
    for (const who of ["admin", "accounts"] as const) {
      const paid = (await seatPage(app, who)).split('data-testid="refund-paid"')[1]!;
      expect(paid).toContain(`Refund paid: ${money(30_000)}, as the principal approved instead of what the rule gives.`);
      expect(paid).toContain("ZZBANK77");
      const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()).split("-");
      expect(paid).toContain(`${d}/${m}/${y}`);
    }
  });

  it("a refund paid by the rule says the rule's words", async () => {
    const app = await seat(await round("MERIT", UGC), PAID);
    await admissions.cancelAdmission(as(), app, { reason: "ZZ another college" });
    await admissions.recordRefund(as(), app, "ZZBANK78");
    expect((await seatPage(app)).split('data-testid="refund-paid"')[1]).toContain(`Refund paid: ${money(29_000)} (${T("collegeOffice.slabUGC_LESS_1000")}).`);
  });

  it("the accounts desk is not told to do what only the office may, and its way back is the refunds page by its name", async () => {
    const app = await seat(await round("MERIT", { rule: "UGC_2024", lastDateKey: "2030-08-31" }));
    const accounts = await seatPage(app, "accounts");
    expect(accounts).not.toContain(T("collegeOffice.refuseRefundUgcDays"));
    expect(accounts).toContain("The college office enters them on the round");
    expect(accounts).not.toContain(T("collegeOffice.backToRound"));
    expect(accounts).toMatch(new RegExp(`href="/admin/college-admissions/refunds"[^>]*>${T("collegeDesks.refundsTitle")}<`));
    const office = await seatPage(app);
    expect(office).toContain(T("collegeOffice.refuseRefundUgcDays"));
    expect(office).toContain(T("collegeOffice.backToRound"));
  });
});

describe("the previews, in a page", () => {
  let dom: Dom;
  beforeAll(async () => {
    await loadDictionary(dictionaryAsset("en").href, async () => ({ ok: true, json: async () => dictionaryFor("en") }));
    dom = await setUpDom("http://localhost:3000/admin/academics/placing");
  });
  afterAll(async () => {
    await dom.unmountAll();
    dom.window.close();
    vi.unstubAllGlobals();
    (globalThis as { React?: typeof React }).React = React;
  });
  beforeEach(() => void (placing.answers.length = 0));
  const inApp = (node: React.ReactNode) => dom.mount(dom.React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], dom.React.createElement(ToastProvider, null, node)));
  const type = (box: HTMLTextAreaElement, value: string) =>
    dom.act(() => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value")!.set!.call(box, value);
      box.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });

  it("OFF-3: the pasted text stays in the box where a line was refused, with the refused lines under it, and goes once every line is in", async () => {
    await signIn("admin");
    const { ActionForm } = await import("@/components/ui/action-form");
    const { TextAreaField } = await import("@/components/ui/field");
    const h = dom.React.createElement;
    const r = await round("CAP_1");
    const { host } = await inApp(h(ActionForm, { action: actions.importAllotmentsAction, children: [h("input", { key: "r", type: "hidden", name: "roundId", value: r, readOnly: true }), h(TextAreaField, { key: "t", name: "text", label: "ZZ list" })] }));
    const box = () => host.querySelector("textarea")!;
    const send = async () => {
      await dom.act(async () => void host.querySelector("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
      for (let i = 0; i < 100 && host.querySelector("form")!.getAttribute("aria-busy"); i++) await dom.act(async () => void (await new Promise((done) => setTimeout(done, 50))));
    };
    await type(box(), LIST);
    await send();
    expect(box().value).toBe(LIST);
    expect(host.querySelector('form [role="status"]')!.textContent).toContain(REASONS[0]);
    await type(box(), `${GOOD}\n2,EN${SUFFIX}02,ZZ Bela NoId,F,OPEN,GOPENS,ZWBSC,12`);
    await send();
    expect(box().value).toBe("");
    __resetCookies();
  });

  it("OFF-24: a row whose class the school does not have is counted as one that needs a look, on the button too", async () => {
    const { IntakeForm } = await import("@/app/(app)/admin/intake/form");
    for (const college of [false, true]) {
      const { host } = await inApp(dom.React.createElement(IntakeForm, { classNames: ["ZZ Class A"], today: "2026-12-05", college }));
      const box = host.querySelector<HTMLTextAreaElement>('[data-testid="intake-list"]')!;
      const button = host.querySelector<HTMLButtonElement>('[data-testid="intake-admit"]')!;
      const said = () => host.querySelector('[data-testid="intake-preview"] p')!.textContent;
      await type(box, "name,date of birth,class\nZZ Asha,13/03/2008,zz class a\nZZ Bela,14/03/2008,ZZ Nowhere");
      expect(said()).toBe("1 ready to admit · 1 need a look");
      expect(button.textContent).toBe(T("intake.admitOne"));
      expect(button.disabled).toBe(false);
      await type(box, "name,date of birth,class\nZZ Bela,14/03/2008,ZZ Nowhere");
      expect(said()).toBe("0 ready to admit · 1 need a look");
      expect(button.disabled).toBe(true);
      await type(box, "name,date of birth,class\nZZ Asha,13/03/2008,ZZ Class A\nZZ Chitra,14/03/2008,");
      expect(said()).toBe("2 ready to admit");
      expect(button.textContent).toBe(T("intake.admitMany", { count: 2 }));
    }
  });

  const placingApp = async () => {
    const { PlacingForm } = await import("@/app/(app)/admin/academics/placing/placing-form");
    const desk = { year: 2026, years: [2026], categories: [], seatKinds: [], counts: { students: 0, noEnrolment: 0, noCategory: 0, noSeatKind: 0, differs: 0 }, rows: [], total: 0, page: 1, pages: 1 };
    const { host } = await inApp(dom.React.createElement(PlacingForm, { desk: desk as never, canEdit: true, query: "" }));
    await type(host.querySelector("textarea")!, "ZZ sheet");
    return { shown: () => host.querySelector('[data-testid="placing-shown"]')!, press: (label: string) => dom.click([...host.querySelectorAll("button")].find((b) => b.textContent === label)) };
  };

  it("OFF-18: a student with no seat is said to need one first, and not that no fee is published", async () => {
    // Enrolled with no seat, so no year of study, beside one who has both; the college has published no fee.
    const [bare, seated] = [await student(false, true), await student(true, true)];
    const preview = await placeStudents(as(), { preview: true, students: [bare, seated].map((studentMembershipId) => ({ studentMembershipId, socialCategory: "OBC" as const })) });
    expect(preview.refused).toEqual([]);
    placing.answers.push({ ok: true, result: preview });
    const { shown, press } = await placingApp();
    await press(T("collegeOffice.placingCheck"));
    const lineOf = (id: string) => shown().querySelectorAll("tbody tr")[preview.lines.findIndex((l) => l.studentMembershipId === id)]!.textContent;
    expect(lineOf(bare)).toContain("No year of study yet, so no fee can be shown. Give a seat under Students first.");
    expect(lineOf(bare)).not.toContain(T("collegeOffice.placingFeeNone"));
    expect(lineOf(seated)).toContain(T("collegeOffice.placingFeeNone"));
  });

  it("OFF-19: what a save did stands under 'What changed', and a check under 'What will change'", async () => {
    const preview = await placeStudents(as(), { preview: true, students: [{ studentMembershipId: await student(true, true), socialCategory: "OBC" }] });
    const saved: PlacingResult = { ...preview, preview: false, changed: 1, refused: [{ line: 3, name: "ZZ Refused", reason: "ZZ why" } as PlacingResult["refused"][number]] };
    placing.answers.push({ ok: true, result: preview }, { ok: true, result: saved });
    const { shown, press } = await placingApp();
    await press(T("collegeOffice.placingCheck"));
    expect(shown().querySelector("h3")!.textContent).toBe("What will change");
    await press(T("collegeOffice.placingSave"));
    expect(shown().querySelector("h3")!.textContent).toBe("What changed");
  });
});
