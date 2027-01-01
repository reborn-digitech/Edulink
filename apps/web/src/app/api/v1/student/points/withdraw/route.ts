import { activityPointWithdrawSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { withdrawPoints } from "@/lib/activity-points";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/student/points/withdraw — a claim for activity points that still waits, taken back by its student. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("STUDENT");
    const parsed = activityPointWithdrawSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(await withdrawPoints(ctx, parsed.data));
  } catch (error) {
    return moduleFailure(error, "api/v1/student/points/withdraw");
  }
}
