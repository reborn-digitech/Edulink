import { myUndertakingsQuerySchema, myUndertakingsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok } from "@/lib/api-v1";
import { myUndertakings } from "@/lib/ragging-undertakings";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/college/undertakings/mine — A student's anti-ragging undertakings year by year: their own, or a guardian's child's. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("STUDENT", "PARENT");
    const parsed = myUndertakingsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(myUndertakingsSchema.parse(await myUndertakings(ctx, parsed.data.studentMembershipId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/undertakings/mine");
  }
}
