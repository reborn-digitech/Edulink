import { activitiesSchema, activityChangeSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { updateActivity } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/activities/{activityId} — Correct an activity of the register while its year's report is open. */
export async function POST(request: Request, { params }: { params: Promise<{ activityId: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "HOD");
    const parsed = activityChangeSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(activitiesSchema.parse(await updateActivity(ctx, (await params).activityId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/activities/[activityId]");
  }
}
