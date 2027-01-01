import { activityPointsQuerySchema, activityPointsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { pointClaims } from "@/lib/activity-points";
import { apiInvalid, ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/academics/points — the claims for activity points the caller reads: those that wait, or those decided. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD", "ADMIN", "PRINCIPAL");
    const parsed = activityPointsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(activityPointsSchema.parse(await pointClaims(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/points");
  }
}
