import { qualityPlanSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { qualityPlan, removeDevelopmentPlan } from "@/lib/quality-plan";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/plan/{year}/remove — Take a plan that holds no goal off the record. */
export async function POST(_request: Request, { params }: { params: Promise<{ year: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const year = Number((await params).year);
    // A year that is no number names no plan.
    await removeDevelopmentPlan(ctx, Number.isInteger(year) && year > 0 && year < 10_000 ? year : 0);
    return ok(qualityPlanSchema.parse(await qualityPlan(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/plan/[year]/remove");
  }
}
