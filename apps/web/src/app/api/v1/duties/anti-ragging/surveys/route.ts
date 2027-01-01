import { COMMITTEE_STAFF_ROLES, raggingSurveysOpenedSchema, raggingSurveysOpenSchema, raggingSurveysSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { openRaggingSurveys, raggingSurveys } from "@/lib/ragging-surveys";
import { moduleFailure } from "@/lib/rule-refusal";

const WHERE = "api/v1/duties/anti-ragging/surveys";

/** GET /api/v1/duties/anti-ragging/surveys — The first-years' fortnightly surveys on ragging, and the totals of those that are over. */
export async function GET() {
  try {
    return ok(raggingSurveysSchema.parse(await raggingSurveys(await requireApiRoles(...COMMITTEE_STAFF_ROLES))));
  } catch (error) {
    return moduleFailure(error, WHERE);
  }
}

/** POST /api/v1/duties/anti-ragging/surveys — One survey for each fortnight of three months from the first day. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles(...COMMITTEE_STAFF_ROLES);
    const parsed = raggingSurveysOpenSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(raggingSurveysOpenedSchema.parse(await openRaggingSurveys(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, WHERE);
  }
}
