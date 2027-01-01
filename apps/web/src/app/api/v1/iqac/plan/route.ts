import { developmentPlanSaveSchema, qualityPlanQuerySchema, qualityPlanSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { qualityPlan, saveDevelopmentPlan } from "@/lib/quality-plan";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/plan — The development plan with its goals, the quality cell's own targets, and each audit and review with its findings. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    const parsed = qualityPlanQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(qualityPlanSchema.parse(await qualityPlan(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/plan");
  }
}

/** POST /api/v1/iqac/plan — Write a development plan, or put its years and words right. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = developmentPlanSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await saveDevelopmentPlan(ctx, parsed.data);
    return ok(qualityPlanSchema.parse(await qualityPlan(ctx, { year: parsed.data.year })));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/plan");
  }
}
