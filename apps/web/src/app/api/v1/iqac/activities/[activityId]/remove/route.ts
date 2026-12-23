import { activitiesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { removeActivity } from "@/lib/iqac";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/activities/{activityId}/remove — Take off an activity entered wrongly: the desk any, an HOD the department's and their own (audited iqac.activity.remove). */
export async function POST(_request: Request, { params }: { params: Promise<{ activityId: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "HOD");
    const p = await params;
    return ok(activitiesSchema.parse(await removeActivity(ctx, p.activityId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/activities/[activityId]/remove");
  }
}
