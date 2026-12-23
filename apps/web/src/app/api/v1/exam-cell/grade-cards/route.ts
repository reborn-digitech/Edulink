import { examActionResultSchema, gradeCardsClassSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { issueGradeCards } from "@/lib/exam-cell-after";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/exam-cell/grade-cards — Issue a whole class's grade cards of one main examination. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER");
    const parsed = gradeCardsClassSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examActionResultSchema.parse(await issueGradeCards(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/grade-cards");
  }
}
