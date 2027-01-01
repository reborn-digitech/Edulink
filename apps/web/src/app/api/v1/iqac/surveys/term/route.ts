import { termFeedbackResultSchema, termFeedbackSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { openTermFeedback } from "@/lib/iqac-surveys";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/surveys/term — Open course feedback for every course of a term in the departments named. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = termFeedbackSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(termFeedbackResultSchema.parse(await openTermFeedback(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/surveys/term");
  }
}
