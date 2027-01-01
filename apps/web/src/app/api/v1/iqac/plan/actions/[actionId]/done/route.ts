import { qualityActionDoneSchema, qualityPlanSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { finishQualityAction, qualityPlan } from "@/lib/quality-plan";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/plan/actions/{actionId}/done — What was done about a goal or a finding, and the day it was closed. */
export async function POST(request: Request, { params }: { params: Promise<{ actionId: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const { actionId } = await params;
    const parsed = qualityActionDoneSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await finishQualityAction(ctx, actionId, parsed.data);
    return ok(qualityPlanSchema.parse(await qualityPlan(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/plan/actions/[actionId]/done");
  }
}
