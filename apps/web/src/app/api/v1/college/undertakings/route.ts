import { undertakingsQuerySchema, undertakingsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok } from "@/lib/api-v1";
import { undertakings } from "@/lib/ragging-undertakings";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/college/undertakings — Whose anti-ragging undertaking of a year is missing, by course, and what is recorded of each student. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = undertakingsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(undertakingsSchema.parse(await undertakings(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/undertakings");
  }
}
