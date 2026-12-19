import { passCheckoutBodySchema, passCheckoutMadeSchema } from "@edulink/contracts";
import { openPassCheckout } from "@/lib/pass-orders";
import { apiFailure, apiInvalid, budget, ok, readJson } from "@/lib/api-v1";
import { formatPaise } from "@edulink/i18n";
import { getLocale } from "@/lib/i18n/server";
import { refused } from "@/app/api/v1/shared/helpers";
import { requireApiSession } from "@/lib/api-reads/shared";
import { assertPassRole, PASS_BUYER_ROLES } from "../guard";

/** Orders a person may open in an hour: a panel reopened is the same order, so this is generous for a person and tight for a loop. */
const CHECKOUT_BUDGET = { limit: 30, windowMs: 60 * 60 * 1000 };

/** Whether a body names a school and a role (decision 0012, point 17), asked before the body is judged. */
const namesASchool = (body: unknown): boolean => typeof body === "object" && body !== null && (body as { at?: unknown }).at !== undefined;

/**
 * POST /api/v1/account/pass/checkout — a pass's order at the company's gateway: a plan and a period, for oneself or
 * (a guardian) for one child, or for oneself at a school and a role the body names and the account holds a place in
 * (decision 0012, point 17). The price is the price at the holder's school today with its GST, never the client's; a
 * refusal that names a price writes it in the request's language. A body that names no school meets the buyer's role
 * before it is judged.
 */
/** A refusal's money: the library's paise, written in the request's language (decision 0012, point 19). */
async function inWords(vars?: Record<string, string | number>): Promise<Record<string, string | number> | undefined> {
  if (!vars) return vars;
  const locale = await getLocale();
  return Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, (k === "amount" || k === "total") && typeof v === "number" ? formatPaise(v, locale, { always: true }) : v]));
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApiSession();
    const body: unknown = await readJson(request);
    // A body that names no school is the session's own: its role is asked first, so a role the door refuses is a 403.
    if (!namesASchool(body)) assertPassRole(ctx, ...PASS_BUYER_ROLES);
    const parsed = passCheckoutBodySchema.safeParse(body);
    if (!parsed.success) return apiInvalid(parsed);
    const over = await budget(`pass-checkout:${ctx.user.id}`, CHECKOUT_BUDGET.limit, CHECKOUT_BUDGET.windowMs);
    if (over) return over;
    const result = await openPassCheckout(ctx, parsed.data);
    if (!result.ok) return refused(result.errorKey, await inWords(result.vars));
    return ok(passCheckoutMadeSchema.parse({ order: result.order, checkout: result.checkout }));
  } catch (error) {
    return apiFailure(error, "api/v1/account/pass/checkout");
  }
}
