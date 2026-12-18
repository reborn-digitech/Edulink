"use server";

import { revalidatePath } from "next/cache";
import { GRANT_LIST_MAX, operatorGrantLinesBodySchema, operatorPersonPlanBodySchema, platformFeatureSchema, type GrantPlaceState } from "@edulink/contracts";
import { getLocale, getT } from "@/lib/i18n/server";
import { formatInZone } from "@/lib/dates";
import { grantByLines, lookupEntitlements, PLAN_NAME_KEY, revokeEntitlement } from "@/lib/person-plans";
import { operatorPassOrdersOf } from "@/lib/pass-orders";
import { formatPaise } from "@edulink/i18n";
import { askConfirmation, changePersonPlan } from "@/lib/plan-ask";
import { requireApiUser, AccessError } from "@/lib/tenancy";
import { assertSuperuser } from "@/lib/superuser";
import { setFeature } from "@/lib/platform-features";
import { FEATURE_META } from "@/lib/feature-meta";

/**
 * The operator's switch for one platform feature (15 Oct 2026). Re-reads the session and re-asserts the
 * flag, as every operator action does: the /root layout gates the page, but an action is its own entry
 * point. The library audits the change and refuses anybody but the operator; the app admin has no switch.
 */
type Result = { ok: true; message: string } | { ok: false; error: string };

export async function setFeatureAction(code: string, on: boolean): Promise<Result> {
  const t = await getT();
  try {
    const session = await requireApiUser();
    assertSuperuser(session);
    const parsed = platformFeatureSchema.safeParse(code);
    if (!parsed.success) return { ok: false, error: t("platformFeatures.unknown") };
    const result = await setFeature(session, parsed.data, on);
    revalidatePath("/root/features");
    revalidatePath("/root");
    if (!result.changed) return { ok: true, message: t("platformFeatures.unchanged") };
    const name = t(FEATURE_META[parsed.data].nameKey);
    return { ok: true, message: on ? t("platformFeatures.switchedOn", { name }) : t("platformFeatures.switchedOff", { name }) };
  } catch (error) {
    if (error instanceof AccessError) return { ok: false, error: t(error.key, error.vars) };
    console.error("[root/features]", error);
    return { ok: false, error: t("common.tryAgainMoment") };
  }
}

/* ---- plans (16 Oct 2026): the plans sold per person, the grant and the revoke (src/lib/person-plans.ts) ---- */


type PlanInput = { code: string; pricePaise?: number; yearlyPricePaise?: number; active?: boolean; expect?: { active: boolean } };

/**
 * What moving a plan's switch would do, in the operator's language, for the page's confirm (decision 0010; C4 point 4,
 * rule 12: the server's sentence). Writes nothing. The switch as the page read it comes with it (`expect`, required here).
 */
export async function previewPlanAction(input: { code: string; active: boolean; expect: { active: boolean } }): Promise<{ ok: true; sentence: string } | { ok: false; error: string }> {
  const t = await getT();
  try {
    const session = await requireApiUser();
    assertSuperuser(session);
    const parsed = operatorPersonPlanBodySchema.safeParse({ ...input, preview: true });
    if (!parsed.success || !parsed.data.expect) return { ok: false, error: t("plans.changedMeanwhile") };
    const result = await changePersonPlan(session, parsed.data);
    if ("ok" in result) return { ok: false, error: t(result.errorKey, result.errorVars) };
    return { ok: true, sentence: await askConfirmation(t, parsed.data.code, input.active, result, await getLocale()) };
  } catch (error) {
    if (error instanceof AccessError) return { ok: false, error: t(error.key, error.vars) };
    console.error("[root/features plans]", error);
    return { ok: false, error: t("common.tryAgainMoment") };
  }
}

/**
 * One plan's prices (paise) or its active switch; audited by the library, a no-op when nothing changes. A move of the switch
 * carries the switch as the page read it (`expect`, required by this page's action, C4a point 5): one that no longer stands is
 * refused by name. Through premium (decision 0010): a saved move of the Student or Teacher plan tells the offices whose bill
 * it moves (plan-ask.ts).
 */
export async function setPlanAction(input: PlanInput): Promise<Result> {
  const t = await getT();
  try {
    const session = await requireApiUser();
    assertSuperuser(session);
    const parsed = operatorPersonPlanBodySchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: t("plans.priceInvalid") };
    if (parsed.data.active !== undefined && !parsed.data.expect) return { ok: false, error: t("plans.changedMeanwhile") };
    const result = await changePersonPlan(session, { ...parsed.data, preview: false });
    if ("ok" in result) return { ok: false, error: t(result.errorKey, result.errorVars) };
    revalidatePath("/root/features");
    const name = t(PLAN_NAME_KEY[parsed.data.code]);
    return { ok: true, message: result.changed ? t("plans.saved", { name }) : t("plans.unchanged") };
  } catch (error) {
    if (error instanceof AccessError) return { ok: false, error: t(error.key, error.vars) };
    console.error("[root/features plans]", error);
    return { ok: false, error: t("common.tryAgainMoment") };
  }
}

/**
 * The grant by email address or phone number, to one person or a list: the lines as typed, one a line. A
 * preview first, which names whom each line finds and answers its time; then the grant, which sends back the account
 * each line's preview found and that time. The numbers travel in this action's body, never in an address.
 */
/** One line as the console shows it: whom it found, why it gives nothing, and the window given, as words. */
type GrantLineShown = { n: number; found: { userId: string; name: string; places: { role: string; school: string; left: boolean; state: GrantPlaceState }[] } | null; refused: string | null; granted: { from: string; to: string } | null };

export async function grantLinesAction(input: { text: string; plan: string; months: number; note?: string; preview: boolean; accounts?: (string | null)[]; previewedAt?: string }): Promise<{ ok: true; preview: boolean; message: string; lines: GrantLineShown[]; previewedAt?: string } | { ok: false; error: string }> {
  const t = await getT();
  try {
    const session = await requireApiUser();
    assertSuperuser(session);
    const lines = input.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length > GRANT_LIST_MAX) return { ok: false, error: t("plans.grantListTooLong", { max: GRANT_LIST_MAX }) };
    const parsed = operatorGrantLinesBodySchema.safeParse({ lines, plan: input.plan, months: input.months, note: input.note?.trim() ? input.note : undefined, preview: input.preview, accounts: input.accounts, previewedAt: input.previewedAt });
    if (!parsed.success) return { ok: false, error: t("plans.grantLinesInvalid", { max: GRANT_LIST_MAX }) };
    const r = await grantByLines(session, { ...parsed.data, previewedAt: parsed.data.previewedAt ? new Date(parsed.data.previewedAt) : undefined });
    if (!r.preview) revalidatePath("/root/features");
    const locale = await getLocale();
    const until = (d: Date) => formatInZone(d, "Asia/Kolkata", { dateStyle: "medium" }, locale);
    const found = r.lines.filter((l) => l.found && !l.refusedKey).length;
    return {
      ok: true,
      preview: r.preview,
      message: r.preview ? t(found === 1 ? "plans.grantWouldGiveOne" : "plans.grantWouldGive", { count: found }) : t(r.granted === 1 ? "plans.grantGaveOne" : "plans.grantGave", { count: r.granted }),
      lines: r.lines.map((l) => ({ n: l.n, found: l.found, refused: l.refusedKey ? t(l.refusedKey) : null, granted: l.granted ? { from: until(l.granted.validFrom), to: until(l.granted.validTo) } : null })),
      ...(r.previewedAt ? { previewedAt: r.previewedAt.toISOString() } : {}),
    };
  } catch (error) {
    if (error instanceof AccessError) return { ok: false, error: t(error.key, error.vars) };
    console.error("[root/features grant lines]", error);
    return { ok: false, error: t("common.tryAgainMoment") };
  }
}

/** A pass as the lookup by phone number draws it, in words alone, as the page words one for the lookup by email. */
type LookupPass = { id: string; status: string; title: string; holder: string; state: string; line: string };
const PASS_STATUS_KEY = { CREATED: "passes.statusCREATED", PAID: "passes.statusPAID", FAILED: "passes.statusFAILED", REFUNDED: "passes.statusREFUNDED" } as const;

/**
 * One person's entitlements found by an email address or a phone number, the number in this action's body, and the
 * person's passes, as holder or payer, read as the page reads them for the lookup by email.
 */
export async function lookupPersonAction(identifier: string): Promise<
  | { ok: true; person: { name: string; email: string | null } | null; nobody: string | null; entitlements: { id: string; feature: string; plan: string | null; window: string; note: string | null; state: string; live: boolean; open: boolean }[]; passes: LookupPass[] }
  | { ok: false; error: string }
> {
  const t = await getT();
  try {
    const session = await requireApiUser();
    assertSuperuser(session);
    const text = identifier.trim();
    if (!text || text.length > 254) return { ok: false, error: t("plans.grantNotAnAddress") };
    const locale = await getLocale();
    const day = (iso: string) => formatInZone(new Date(iso), "Asia/Kolkata", { dateStyle: "medium" }, locale);
    const r = await lookupEntitlements(session, text);
    const now = new Date();
    const passes = r.person ? await operatorPassOrdersOf(session, r.person.id, now) : [];
    const money = (paise: number) => formatPaise(paise, locale, { always: true });
    return {
      ok: true,
      person: r.person ? { name: r.person.name, email: r.person.email } : null,
      nobody: r.refusedKey ? t(r.refusedKey) : null,
      entitlements: r.entitlements.map((e) => ({
        id: e.id,
        feature: t(FEATURE_META[e.feature].nameKey),
        plan: e.planCode ? t(PLAN_NAME_KEY[e.planCode]) : null,
        window: `${t("plans.window", { from: day(e.validFrom), to: day(e.validTo) })}${e.grantedByName ? ` · ${t("plans.grantedBy", { name: e.grantedByName })}` : ""}`,
        note: e.note,
        state: e.revokedAt ? t("plans.stateRevoked") : e.live ? t("plans.stateLive") : t("plans.stateNotLive"),
        live: e.live,
        open: !e.revokedAt && new Date(e.validTo) > now,
      })),
      passes: passes.map((o) => ({
        id: o.id,
        status: o.status,
        title: t(o.period === "MONTH" ? "passes.titleMonth" : "passes.titleYear", { plan: t(PLAN_NAME_KEY[o.plan]) }),
        holder: t("passes.orderFor", { name: o.holderName }),
        state: t(PASS_STATUS_KEY[o.status]),
        line: `${money(o.totalPaise)} · ${o.payerName} · ${day(o.createdAt)}${o.refundable && o.paidAt ? ` · ${t("passes.refundableUntil", { date: day(new Date(new Date(o.paidAt).getTime() + 7 * 86_400_000).toISOString()) })}` : ""}`,
      })),
    };
  } catch (error) {
    if (error instanceof AccessError) return { ok: false, error: t(error.key, error.vars) };
    console.error("[root/features lookup]", error);
    return { ok: false, error: t("common.tryAgainMoment") };
  }
}

/** End one entitlement now. */
export async function revokeEntitlementAction(id: string): Promise<Result> {
  const t = await getT();
  try {
    const session = await requireApiUser();
    assertSuperuser(session);
    const r = await revokeEntitlement(session, id);
    revalidatePath("/root/features");
    return { ok: true, message: r.changed ? t("plans.revoked") : t("plans.alreadyRevoked") };
  } catch (error) {
    if (error instanceof AccessError) return { ok: false, error: t(error.key, error.vars) };
    console.error("[root/features revoke]", error);
    return { ok: false, error: t("common.tryAgainMoment") };
  }
}
/* ---- end plans ---- */
