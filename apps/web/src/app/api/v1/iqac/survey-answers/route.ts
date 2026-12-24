import { aisheAnswersQuerySchema, aisheAnswersSaveSchema, aisheSurveySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveAisheAnswers, aisheSurvey } from "@/lib/aishe-answers";
import { apiInvalid, budget, HEAVY_READ_BUDGET, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/survey-answers?year= — the national survey's blocks for an academic year: what the records give, what is typed, and what is still lacking. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    const refused = await budget(`heavy:${ctx.user.id}`, HEAVY_READ_BUDGET.limit, HEAVY_READ_BUDGET.windowMs);
    if (refused) return refused;
    const parsed = aisheAnswersQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(aisheSurveySchema.parse(await aisheSurvey(ctx, parsed.data.year)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/survey-answers");
  }
}

/** POST /api/v1/iqac/survey-answers — type what no record holds; refused once the year's survey is marked filed. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const refused = await budget(`heavy:${ctx.user.id}`, HEAVY_READ_BUDGET.limit, HEAVY_READ_BUDGET.windowMs);
    if (refused) return refused;
    const parsed = aisheAnswersSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(aisheSurveySchema.parse(await saveAisheAnswers(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/survey-answers");
  }
}
