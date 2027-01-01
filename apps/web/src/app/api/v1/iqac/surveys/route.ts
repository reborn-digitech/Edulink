import { surveySaveSchema, surveysQuerySchema, surveysSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { createSurvey, listSurveys } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/surveys — The college's surveys, the latest first, 200 to a page. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    const parsed = surveysQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(surveysSchema.parse(await listSurveys(ctx, parsed.data.page)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/surveys");
  }
}

/** POST /api/v1/iqac/surveys — Open a survey: the SSS, course feedback on an offering, exit, alumni, employer, parent or teachers'. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = surveySaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const b = parsed.data;
    return ok(surveysSchema.parse(await createSurvey(ctx, b)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/surveys");
  }
}
