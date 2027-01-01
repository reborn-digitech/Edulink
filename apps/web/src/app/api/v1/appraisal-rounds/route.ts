import { appraisalRoundSaveSchema, appraisalRoundsSchema, appraisalYearQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { appraisalRounds, saveRound } from "@/lib/appraisal-rounds";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/appraisal-rounds — A year's rounds and whose sheet stands where. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("PRINCIPAL");
    const parsed = appraisalYearQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(appraisalRoundsSchema.parse(await appraisalRounds(ctx, parsed.data.year)));
  } catch (error) {
    return moduleFailure(error, "api/v1/appraisal-rounds");
  }
}

/** POST /api/v1/appraisal-rounds — Open a year's round, or put its days right with its id. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("PRINCIPAL");
    const parsed = appraisalRoundSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await saveRound(ctx, parsed.data);
    return ok(appraisalRoundsSchema.parse(await appraisalRounds(ctx, parsed.data.year)));
  } catch (error) {
    return moduleFailure(error, "api/v1/appraisal-rounds");
  }
}
