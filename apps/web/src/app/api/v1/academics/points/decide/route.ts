import { activityPointDecisionSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { decidePoints } from "@/lib/activity-points";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/academics/points/decide — a claim for activity points approved for all or fewer points, refused, or a decision taken back. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD", "ADMIN");
    const parsed = activityPointDecisionSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(await decidePoints(ctx, parsed.data));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/points/decide");
  }
}
