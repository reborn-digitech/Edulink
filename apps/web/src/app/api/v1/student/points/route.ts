import { activityPointClaimSchema, myActivityPointsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { claimPoints, myPoints } from "@/lib/activity-points";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/student/points — a student's activity points of the technical council: the total, what is asked, and each claim. */
export async function GET() {
  try {
    const ctx = await requireApiRoles("STUDENT");
    return ok(myActivityPointsSchema.parse(await myPoints(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/student/points");
  }
}

/** POST /api/v1/student/points — points claimed for an activity, or a claim refused or withdrawn sent again. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("STUDENT");
    const parsed = activityPointClaimSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(await claimPoints(ctx, parsed.data));
  } catch (error) {
    return moduleFailure(error, "api/v1/student/points");
  }
}
