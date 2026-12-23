/**
 * ADMIT-01, the owner's decision of 23 December 2026, "Once per round": the platform suggests the refund rule from the
 * programme's council, the office confirms it and its announced days once on the admission round, and every
 * cancellation in the round follows it. Nothing is chosen on a single seat, and no other rule is fallen back on.
 *
 * Two scratch ZZ colleges of this suite's own, removed in afterAll by the ids collected here.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import * as contracts from "@edulink/contracts";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies } from "../tests/stubs/next-headers";
import * as admissions from "@/lib/college-admissions";
import { translator } from "@/lib/i18n/dictionary";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider } from "@/lib/i18n/provider";
import { ToastProvider } from "@/components/ui/toast";
import { POST as cancelPost } from "@/app/api/v1/college/admissions/applications/[applicationId]/cancel/route";
import AdmissionsPage from "@/app/(app)/admin/college-admissions/page";
import ApplicationPage from "@/app/(app)/admin/college-admissions/[applicationId]/page";
import * as actions from "@/app/(app)/accounts/actions";
import { FORM_IDLE, type FormState } from "@/lib/form-state";

vi.mock("next/cache", async (actual) => ({ ...(await actual<typeof import("next/cache")>()), revalidatePath: () => undefined }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const ids: Record<string, string> = {};
const madeUsers: string[] = [];
const T = translator("en");
let n = 0;

type Who = "admin" | "accounts" | "principal" | "otherAdmin";
const ROLE = { admin: "ADMIN", accounts: "ACCOUNTS", principal: "PRINCIPAL", otherAdmin: "ADMIN" } as const;
const collegeOf = (who: Who) => (who === "otherAdmin" ? ids.other! : ids.college!);
const as = (who: Who = "admin"): ActiveContext => ({
  sessionId: "zz-gap-refunds",
  membershipId: ids[`${who}M`]!,
  schoolId: collegeOf(who),
  role: ROLE[who],
  user: {
    id: ids[who]!, name: "ZZ Gap refunds office", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
    prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null },
  },
});

type Rules = contracts.RefundRules;
async function round(key: string, programme: string | null, refundRules?: Rules): Promise<string> {
  ids[key] = (await admissions.saveRound(as(), { programmeId: programme ? ids[programme]! : null, intakeYear: 2031, kind: "MERIT", name: `ZZ Gap ${key} ${STAMP}`, opensOn: "2026-06-01", closesOn: "2030-05-31", seats: {}, ...(refundRules ? { refundRules } : {}) })).id;
  return ids[key]!;
}
/** Rs 1,00,000 paid on a seat, the seat offered and its fee received. */
async function paidSeat(roundId: string, programme = "btech", data: Record<string, unknown> = {}): Promise<string> {
  n += 1;
  return (await db.collegeApplication.create({ data: { schoolId: ids.college!, roundId, programmeId: ids[programme]!, number: 1000 + n, applicantName: `ZZ ${n} Gap Refund`, category: "OPEN", quota: "INSTITUTE", status: "FEE_DUE", birthdate: new Date("2006-05-20T00:00:00Z"), admissionFeePaise: 10_000_000, admissionFeePaidAt: new Date("2026-06-20T00:00:00Z"), admissionFeeMethod: "BANK", admissionFeeRef: "ZZUTR", ...data } as never, select: { id: true } })).id;
}
const on = (day: string) => new Date(`${day}T06:00:00Z`);
const LAST = "2026-08-31";
/** 45 days before the last date of admission, and before classes begin on 10 August. */
const EARLY = on("2026-07-17");
const TECHNICAL: Rules = { rule: "AICTE", lastDateKey: LAST, classesStartKey: "2026-08-10" };
const cancel = (id: string, more: Record<string, unknown> = {}, now: Date = EARLY) => admissions.cancelAdmission(as(), id, { reason: "ZZ another college", ...more } as Parameters<typeof admissions.cancelAdmission>[2], now);
const given = async (p: Promise<contracts.CollegeApplicationView>) => {
  const a = await p;
  return [a.status, a.refundPaise, a.refundSlab];
};
async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "went through";
  } catch (e) {
    return (e as { key?: string }).key ?? String(e);
  }
}
const statusOf = async (id: string) => (await db.collegeApplication.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
const rulesOf = async (roundId: string) => admissions.refundRulesOf((await db.admissionRound.findUniqueOrThrow({ where: { id: roundId } })).refundRulesJson);

async function signIn(who: Who): Promise<void> {
  __resetCookies();
  await createSession(ids[who]!, { schoolId: collegeOf(who), role: ROLE[who] });
}
async function drawn(page: () => Promise<React.ReactNode>, who: Who): Promise<string> {
  await signIn(who);
  const tree = await page();
  __resetCookies();
  return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, tree))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
}
const roundPage = (roundId: string, who: Who = "admin") => drawn(() => AdmissionsPage({ searchParams: Promise.resolve({ round: roundId }) }), who);
const seatPage = (applicationId: string, who: Who = "admin") => drawn(() => ApplicationPage({ params: Promise.resolve({ applicationId }), searchParams: Promise.resolve({}) }), who);
async function sent(action: (previous: FormState, form: FormData) => Promise<FormState>, fields: Record<string, string>, who: Who = "admin"): Promise<FormState> {
  await signIn(who);
  const form = new FormData();
  for (const [k, v] of Object.entries({ back: "/admin/college-admissions", ...fields })) form.set(k, v);
  const answer = await action(FORM_IDLE, form);
  __resetCookies();
  return answer;
}
async function door(applicationId: string, body: Record<string, unknown>): Promise<{ status: number; text: string }> {
  await signIn("admin");
  const res = await cancelPost(new Request("http://localhost/api/v1/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "ZZ another college", ...body }) }), { params: Promise.resolve({ applicationId }) });
  __resetCookies();
  return { status: res.status, text: await res.text() };
}

beforeAll(async () => {
  for (const [key, slug] of [["college", "a"], ["other", "b"]] as const) {
    ids[key] = (await db.school.create({ data: { name: `ZZ Gap refunds ${slug} ${STAMP}`, slug: `zz-gap-refunds-${slug}-${STAMP}`, code: `ZR${slug.toUpperCase()}${SUFFIX}`, contactEmail: `zz-gap-refunds-${slug}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", region: "Maharashtra", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
    await db.schoolModule.createMany({ data: ["ADMISSIONS", "ACADEMICS", "FEES"].map((module) => ({ schoolId: ids[key]!, module })) });
  }
  for (const who of ["admin", "accounts", "principal", "otherAdmin"] as const) {
    ids[who] = (await db.user.create({ data: { name: `ZZ Gap refunds ${who}`, email: `zz-gap-refunds-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}" }, select: { id: true } })).id;
    madeUsers.push(ids[who]!);
    ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: collegeOf(who), role: ROLE[who], status: "ACTIVE" }, select: { id: true } })).id;
  }
  const dept = await db.department.create({ data: { schoolId: ids.college!, code: `ZR${SUFFIX}`, name: "ZZ Gap Department" }, select: { id: true } });
  for (const [key, regulator] of [["ba", "UGC"], ["btech", "AICTE"]] as const) ids[key] = (await db.programme.create({ data: { schoolId: ids.college!, departmentId: dept.id, code: `ZR${key.toUpperCase()}`, name: `ZZ Gap ${key}`, level: "UG", durationYears: 3, regulator }, select: { id: true } })).id;
});

afterAll(async () => {
  for (const school of [ids.college, ids.other]) {
    if (!school) continue;
    await db.auditLog.deleteMany({ where: { schoolId: school } });
    await db.school.deleteMany({ where: { id: school } });
  }
  if (madeUsers.length) await db.user.deleteMany({ where: { id: { in: madeUsers } } });
  await db.$disconnect();
});

describe("ADMIT-01: every cancellation follows the rule confirmed on its round", () => {
  it("a technical course, Rs 1,00,000 paid, cancelled 45 days before the last date and before classes: Rs 99,000, with nothing typed", async () => {
    expect(await given(cancel(await paidSeat(await round("technical", "btech", TECHNICAL))))).toEqual(["CANCELLED", 9_900_000, "AICTE_BEFORE_START"]);
  });

  it("the same course in a round whose rule is not confirmed is refused, days or no days, and the seat stands", async () => {
    const seat = await paidSeat(await round("open", "btech"));
    expect(await refusal(cancel(seat, { lastDateKey: LAST }))).toBe("collegeOffice.refuseRefundNoRule");
    await admissions.saveRoundRefundRules(as(), ids.open!, { lastDateKey: LAST, classesStartKey: "2026-08-10" });
    expect(await refusal(cancel(seat))).toBe("collegeOffice.refuseRefundNoRule");
    expect(await statusOf(seat)).toBe("FEE_DUE");
  });

  it("a round without a programme, each by its own council: the UGC's days for arts, the technical council's for engineering", async () => {
    const r = await round("mixed", null, { byCouncil: true, lastDateKey: LAST, wholeUntilKey: "2026-07-31", flatUntilKey: "2026-08-20", classesStartKey: "2026-07-20" });
    expect(await given(cancel(await paidSeat(r, "ba")))).toEqual(["CANCELLED", 10_000_000, "UGC_WHOLE"]);
    expect(await given(cancel(await paidSeat(r, "ba"), {}, on("2026-08-01")))).toEqual(["CANCELLED", 9_900_000, "UGC_LESS_1000"]);
    expect(await given(cancel(await paidSeat(r, "btech")))).toEqual(["CANCELLED", 9_900_000, "AICTE_BEFORE_START"]);
    expect(await refusal(cancel(await paidSeat(r, "btech"), {}, on("2026-08-01")))).toBe("collegeOffice.refuseRefundAfterStart");
  });

  it("the days moved after one refund: that refund stands, the next follows the new days, and the office is told how many stand", async () => {
    const r = await round("moved", "btech", TECHNICAL);
    const first = await paidSeat(r);
    const day = on("2026-08-05");
    expect(await given(cancel(first, {}, day))).toEqual(["CANCELLED", 9_900_000, "AICTE_BEFORE_START"]);
    const answer = await sent(actions.saveRoundRefundAction, { roundId: r, rule: "AICTE", lastDateKey: LAST, classesStartKey: "2026-08-01" });
    expect(answer).toMatchObject({ ok: true, message: T("collegeOffice.roundRefundSavedAfter", { n: 1 }) });
    expect(await given(cancel(first, {}, day))).toEqual(["CANCELLED", 9_900_000, "AICTE_BEFORE_START"]);
    expect(await given(cancel(await paidSeat(r), { seatRefilled: true, refilledSharePaise: 1_200_000 }, day))).toEqual(["CANCELLED", 8_700_000, "AICTE_SEAT_REFILLED"]);
    expect(await roundPage(r)).toContain(T("collegeOffice.roundRefundRecorded", { n: 2 }));
    const log = await db.auditLog.findFirstOrThrow({ where: { schoolId: ids.college!, action: "college.admissions.roundRefund", targetId: r }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(log)).toContain("2026-08-10");
  });

  it("each day a rule needs is asked for by name when the round lacks it; one it does not yet need is not", async () => {
    const r = await round("lacking", "ba");
    const seat = await paidSeat(r, "ba");
    const under = async (rules: Rules, day: string) => {
      await admissions.saveRoundRefundRules(as(), r, rules);
      return refusal(cancel(seat, {}, on(day)));
    };
    expect(await under({ rule: "AICTE", lastDateKey: LAST }, "2026-07-17")).toBe("collegeOffice.refuseRefundStart");
    expect(await under({ rule: "UGC_2018" }, "2026-07-17")).toBe("collegeOffice.refuseRefundLastDay");
    expect(await under({ rule: "UGC_2024", lastDateKey: LAST }, "2026-07-17")).toBe("collegeOffice.refuseRefundUgcDays");
    expect(await under({ rule: "UGC_2024", wholeUntilKey: "2026-07-31" }, "2026-08-01")).toBe("collegeOffice.refuseRefundUgcDays");
    expect(await under({ rule: "UGC_2024", wholeUntilKey: "2026-07-31", flatUntilKey: "2026-08-20" }, "2026-08-21")).toBe("collegeOffice.refuseRefundLastDay");
    expect(await statusOf(seat)).toBe("FEE_DUE");
    expect(await given(cancel(seat))).toEqual(["CANCELLED", 10_000_000, "UGC_WHOLE"]);
  });

  it("classes begun and the seat not filled again: nothing of the fee comes back, and a share with it is a contradiction", async () => {
    const seat = await paidSeat(await round("begun", "btech", TECHNICAL));
    const late = on("2026-08-25");
    expect(await refusal(cancel(seat, { seatRefilled: false, refilledSharePaise: 1_200_000 }, late))).toBe("collegeOffice.refuseRefundAfterStart");
    expect(await refusal(cancel(seat, { seatRefilled: true }, late))).toBe("collegeOffice.refuseRefundAfterStart");
    expect(await given(cancel(seat, { seatRefilled: false }, late))).toEqual(["CANCELLED", 0, "AICTE_SEAT_NOT_FILLED"]);
    expect(admissions.refundFor({ rule: "AICTE", paidPaise: 10_000_000, cautionPaise: 500_000, cancelKey: "2026-08-25", classesStartKey: "2026-08-10", seatRefilled: false }).refundPaise).toBe(500_000);
  });

  it("the API: no rule is served by the round's, the round's own rule named is the same, another rule or day is refused with the sentence", async () => {
    // Classes begin years ahead: the door cancels on the day the test runs.
    const r = await round("api", "btech", { rule: "AICTE", lastDateKey: "2030-08-31", classesStartKey: "2030-08-10" });
    const seat = await paidSeat(r);
    for (const other of [{ rule: "UGC_2018" }, { classesStartKey: "2030-08-11" }, { rule: "AICTE", lastDateKey: "2030-09-30" }, { wholeUntilKey: "2030-07-31" }]) {
      const res = await door(seat, other);
      expect([res.status, res.text.includes(T("collegeOffice.refuseRefundOther"))], JSON.stringify(other)).toEqual([403, true]);
    }
    expect(await statusOf(seat)).toBe("FEE_DUE");
    expect(JSON.parse((await door(seat, { rule: "AICTE", classesStartKey: "2030-08-10" })).text)).toMatchObject({ status: "CANCELLED", refundPaise: 9_900_000 });
    expect(JSON.parse((await door(await paidSeat(r), {})).text)).toMatchObject({ status: "CANCELLED", refundPaise: 9_900_000 });
    const none = await door(await paidSeat(await round("apiopen", "btech")), { lastDateKey: "2030-08-31" });
    expect([none.status, none.text.includes(T("collegeOffice.refuseRefundNoRule"))]).toEqual([403, true]);
  });
});

describe("ADMIT-01: the office confirms the rule once, on the round", () => {
  it("the council points to the rule, and never to the slabs of 2018", () => {
    expect(contracts.REGULATORS.filter((r) => contracts.councilRefundRule(r) === "AICTE")).toEqual(["AICTE"]);
    expect(new Set(contracts.REGULATORS.map(contracts.councilRefundRule))).toEqual(new Set(["AICTE", "UGC_2024"]));
    expect(contracts.refundRulesSchema.safeParse({ rule: "AICTE", byCouncil: true }).success).toBe(false);
  });

  it("the round says its rule is not confirmed, opens on the suggestion, and is confirmed by the form with a day left for later", async () => {
    const r = await round("confirm", "ba");
    const before = await roundPage(r);
    expect(before).toContain(`href="/admin/college-admissions?round=${r}#refund-rule"`);
    const form = (html: string) => html.split('id="refund-rule"')[1]!.split("</form>")[0]!;
    expect(form(before)).toContain(T("collegeOffice.roundRefundNotConfirmed"));
    expect(form(before)).toContain('<option value="UGC_2024" selected="">');
    expect(form(before)).toContain(T("collegeOffice.refundSuggested", { council: "UGC" }));
    expect(form(before)).not.toContain('value="BY_COUNCIL"');
    expect(await sent(actions.saveRoundRefundAction, { roundId: r, wholeUntilKey: "2026-07-31" })).toMatchObject({ ok: false, field: "rule" });
    expect(await sent(actions.saveRoundRefundAction, { roundId: r, rule: "UGC_2024", wholeUntilKey: "2026-07-31" })).toMatchObject({ ok: true, message: T("collegeOffice.roundRefundSaved") });
    const after = await roundPage(r);
    expect(form(after)).toContain(T("collegeOffice.roundRefundConfirmed"));
    expect(form(after)).toContain(T("collegeOffice.roundRefundDaysLeft", { days: `${T("collegeOffice.lastDate")}, ${T("collegeOffice.refundFlatUntil")}` }));
    expect(after).not.toContain(`href="/admin/college-admissions?round=${r}#refund-rule"`);
  });

  it("a round of every programme opens on each by its own council and names the technical ones; the principal reads it and changes nothing", async () => {
    const r = await round("every", null);
    const html = await roundPage(r);
    expect(html).toContain('<option value="BY_COUNCIL" selected="">');
    expect(html).toContain(T("collegeOffice.refundSuggestedEach", { codes: "ZRBTECH" }));
    expect(await sent(actions.saveRoundRefundAction, { roundId: r, rule: "BY_COUNCIL", wholeUntilKey: "2026-07-31" })).toMatchObject({ ok: true });
    expect(await rulesOf(r)).toEqual({ byCouncil: true, wholeUntilKey: "2026-07-31" });
    const principal = await roundPage(r, "principal");
    expect(principal).toContain(T("collegeOffice.refundRuleBY_COUNCIL"));
    expect(principal).toContain(T("collegeOffice.refundDayMissing"));
    expect(principal).not.toContain('data-testid="round-refund-rules"');
  });

  it("a new round asks for the rule: chosen it is confirmed; typed again for its seats it keeps it; another programme asks again", async () => {
    const fields = { name: `ZZ Gap typed ${STAMP}`, kind: "MERIT", intakeYear: "2031", programmeId: ids.btech!, opensOn: "2026-06-01", closesOn: "2030-05-31", seat_OPEN: "60" };
    const typed = async (more: Record<string, string>) => {
      expect(await sent(actions.saveRoundAction, { ...fields, ...more })).toMatchObject({ ok: true });
      return rulesOf((await db.admissionRound.findFirstOrThrow({ where: { schoolId: ids.college!, name: fields.name } })).id);
    };
    expect((await roundPage(ids.every!)).split('data-testid="new-round-refund"')[1]).toContain('<option value="BY_COUNCIL" selected="">');
    expect(await typed({ rule: "", lastDateKey: LAST })).toEqual({ lastDateKey: LAST });
    expect(await typed({ rule: "AICTE", classesStartKey: "2026-08-10" })).toEqual(TECHNICAL);
    expect(await typed({ rule: "UGC_2024", seat_OPEN: "50" })).toEqual(TECHNICAL);
    // Only a day the confirmed round still lacks is taken from the form typed again; the days it has stay.
    expect(await typed({ rule: "AICTE", lastDateKey: "2026-09-30", wholeUntilKey: "2026-07-31" })).toEqual({ ...TECHNICAL, wholeUntilKey: "2026-07-31" });
    expect(await typed({ rule: "", programmeId: ids.ba! })).toEqual({ lastDateKey: LAST, classesStartKey: "2026-08-10", wholeUntilKey: "2026-07-31" });
  });

  it("another college's office can neither read nor change the rule; the accounts desk reads it on the seat's page and cannot write", async () => {
    const r = await round("fence", "btech", { rule: "AICTE", classesStartKey: "2030-08-10" });
    const seat = await paidSeat(r);
    expect((await admissions.listRounds(as("otherAdmin"))).rounds).toEqual([]);
    expect(await refusal(admissions.saveRoundRefundRules(as("otherAdmin"), r, { rule: "UGC_2018" }))).toBe("collegeOffice.notFound");
    expect(await refusal(admissions.refundIfCancelledToday(as("otherAdmin"), seat))).toBe("collegeOffice.notFound");
    expect(await sent(actions.saveRoundRefundAction, { roundId: r, rule: "UGC_2018" }, "accounts")).toMatchObject({ ok: false });
    expect(await rulesOf(r)).toEqual({ rule: "AICTE", classesStartKey: "2030-08-10" });
    const html = (await seatPage(seat, "accounts")).split('data-testid="refund-today"')[1]!;
    expect(html).toContain(T("collegeOffice.refundRuleAICTE"));
    expect(html).toContain("10/08/2030");
    expect(html).not.toContain(T("collegeOffice.cancelSeat"));
  });
});

describe("ADMIT-01: the seat's page says what comes back before the button", () => {
  it("the rule, its day, what comes back and what is kept, and only the reason asked", async () => {
    const seat = await paidSeat(await round("page", "btech", { rule: "AICTE", lastDateKey: "2030-08-31", classesStartKey: "2030-08-10" }));
    const html = (await seatPage(seat)).split('data-testid="refund-today"')[1]!;
    expect(html).toMatch(/₹99,000(\.00)? of the ₹1,00,000(\.00)? paid comes back and ₹1,000(\.00)? is kept/);
    expect(html).not.toContain('type="date"');
    expect(html).not.toContain('name="seatRefilled"');
    // The form carries the rule it showed: changed on the round meanwhile, the press is refused and nothing is recorded.
    const shown = { applicationId: seat, reason: "ZZ another college", rule: "AICTE", lastDateKey: "2030-08-31", classesStartKey: "2030-08-10" };
    await admissions.saveRoundRefundRules(as(), ids.page!, { rule: "UGC_2018", lastDateKey: "2030-08-31" });
    expect(await sent(actions.cancelAdmissionAction, shown)).toMatchObject({ ok: false });
    expect(await statusOf(seat)).toBe("FEE_DUE");
    expect(await sent(actions.cancelAdmissionAction, { ...shown, rule: "UGC_2018", classesStartKey: "" })).toMatchObject({ ok: true });
    expect((await db.collegeApplication.findUniqueOrThrow({ where: { id: seat } })).refundPaise).toBe(9_500_000);
  });

  it("once classes have begun it says both answers and asks whether the seat was filled again", async () => {
    const html = (await seatPage(await paidSeat(await round("pagebegun", "btech", { rule: "AICTE", classesStartKey: "2026-01-05" })))).split('data-testid="refund-today"')[1]!;
    expect(html).toMatch(/₹0(\.00)? of the ₹1,00,000/);
    expect(html).toMatch(/If the seat was filled again, ₹99,000/);
    expect(html).toContain('name="seatRefilled"');
  });

  it("where the rule is not confirmed it says so, leads to the round and has no button", async () => {
    const r = await round("pageopen", "btech");
    const html = (await seatPage(await paidSeat(r))).split('data-testid="refund-today"')[1]!;
    expect(html).toContain(T("collegeOffice.refuseRefundNoRule"));
    expect(html).toContain(`/admin/college-admissions?round=${r}#refund-rule`);
    expect(html).not.toContain(`>${T("collegeOffice.cancelSeat")}</button>`);
  });
});
