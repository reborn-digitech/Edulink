import "server-only";
import { NextResponse } from "next/server";
import { apiErrorSchema } from "@edulink/contracts";
import { getT } from "@/lib/i18n/server";
import { RuleRefusal } from "./access-error";
import { apiFailure } from "./api-v1";

// The class stands in access-error.ts, which imports nothing: what the session's own gate asks (committee-members.ts) throws it.
export { RuleRefusal };

/** The route's catch: a RuleRefusal as 409/422, anything else as apiFailure says. */
export async function moduleFailure(error: unknown, where: string): Promise<NextResponse> {
  if (error instanceof RuleRefusal) {
    const t = await getT();
    const message = t(error.key, error.vars);
    const body = apiErrorSchema.parse({ error: message, code: error.status === 409 ? "CONFLICT" : "BAD_REQUEST", ...(error.field ? { issues: { [error.field]: message } } : {}) });
    return NextResponse.json(body, { status: error.status, headers: { "Cache-Control": "no-store" } });
  }
  return apiFailure(error, where);
}
