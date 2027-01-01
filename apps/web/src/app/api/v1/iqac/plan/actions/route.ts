import { qualityActionSaveSchema, qualityPlanSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { qualityPlan, saveQualityAction } from "@/lib/quality-plan";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/plan/actions — Write a goal or a finding, or put one right by its id. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = qualityActionSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await saveQualityAction(ctx, parsed.data);
    return ok(qualityPlanSchema.parse(await qualityPlan(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/plan/actions");
  }
}
