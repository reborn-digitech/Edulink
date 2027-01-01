import { courseFeedbackSchema, surveysQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { courseFeedback } from "@/lib/iqac-surveys";
import { apiInvalid, ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/feedback — Course feedback on the caller's own courses, and for a head on the department's teachers'. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD");
    const parsed = surveysQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(courseFeedbackSchema.parse(await courseFeedback(ctx, parsed.data.page)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/feedback");
  }
}
