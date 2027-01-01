import { qualityPlanSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { qualityPlan, removeAudit } from "@/lib/quality-plan";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/plan/audits/{activityId}/remove — Take an audit or a review with no findings off the register. */
export async function POST(_request: Request, { params }: { params: Promise<{ activityId: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    await removeAudit(ctx, (await params).activityId);
    return ok(qualityPlanSchema.parse(await qualityPlan(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/plan/audits/[activityId]/remove");
  }
}
