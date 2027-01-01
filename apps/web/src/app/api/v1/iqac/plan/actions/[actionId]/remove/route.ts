import { qualityPlanSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { qualityPlan, removeQualityAction } from "@/lib/quality-plan";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/plan/actions/{actionId}/remove — Take a goal or a finding entered by mistake away. */
export async function POST(_request: Request, { params }: { params: Promise<{ actionId: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    await removeQualityAction(ctx, (await params).actionId);
    return ok(qualityPlanSchema.parse(await qualityPlan(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/plan/actions/[actionId]/remove");
  }
}
