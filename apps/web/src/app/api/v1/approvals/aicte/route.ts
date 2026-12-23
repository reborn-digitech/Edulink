import { aictePointsSchema, aicteSheetQuerySchema, aicteSheetSchema } from "@edulink/contracts";
import { aictePoints, aicteSheet } from "@/lib/aicte-sheet";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/approvals/aicte — The college's own working sheet for AICTE, for a session. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "IQAC", "PRINCIPAL");
    const query = aicteSheetQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return apiInvalid(query);
    return ok(aicteSheetSchema.parse(await aicteSheet(ctx, query.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals/aicte");
  }
}

/** POST /api/v1/approvals/aicte — Shortfalls of the sheet made points under one letter, return or visit. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "IQAC");
    const parsed = aictePointsSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await aictePoints(ctx, parsed.data);
    return ok(aicteSheetSchema.parse(await aicteSheet(ctx, { session: parsed.data.session })));
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals/aicte");
  }
}
