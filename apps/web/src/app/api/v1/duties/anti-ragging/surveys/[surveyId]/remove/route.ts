import { COMMITTEE_STAFF_ROLES, raggingSurveyRemoveSchema, raggingSurveysSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { removeRaggingSurvey } from "@/lib/ragging-surveys";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/duties/anti-ragging/surveys/{surveyId}/remove — A survey nobody has answered taken off, with `rest` every later one too. */
export async function POST(request: Request, { params }: { params: Promise<{ surveyId: string }> }) {
  try {
    const ctx = await requireApiRoles(...COMMITTEE_STAFF_ROLES);
    const parsed = raggingSurveyRemoveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(raggingSurveysSchema.parse(await removeRaggingSurvey(ctx, (await params).surveyId, parsed.data.rest)));
  } catch (error) {
    return moduleFailure(error, "api/v1/duties/anti-ragging/surveys/[surveyId]/remove");
  }
}
