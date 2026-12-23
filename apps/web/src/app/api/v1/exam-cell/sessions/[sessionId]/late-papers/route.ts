import { examActionResultSchema, latePaperAddSchema, latePaperBackSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { addLatePaper, takeLatePaperBack } from "@/lib/exam-cell-after";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ sessionId: string }> };

/** POST /api/v1/exam-cell/sessions/{sessionId}/late-papers — An old paper past its last day, on one student's form by the university's written order. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER");
    const p = await params;
    const parsed = latePaperAddSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examActionResultSchema.parse(await addLatePaper(ctx, p.sessionId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/sessions/[sessionId]/late-papers");
  }
}

/** DELETE /api/v1/exam-cell/sessions/{sessionId}/late-papers — An order put on the wrong student's form is taken back, while nothing stands on the paper. */
export async function DELETE(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER");
    const p = await params;
    const parsed = latePaperBackSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examActionResultSchema.parse(await takeLatePaperBack(ctx, p.sessionId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/sessions/[sessionId]/late-papers");
  }
}
