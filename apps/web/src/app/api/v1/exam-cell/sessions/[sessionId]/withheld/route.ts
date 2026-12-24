import { examActionResultSchema, examReleaseSchema, examWithheldSchema, examWithholdSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { holdResult, releaseResult, withheldView } from "@/lib/exam-withheld";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ sessionId: string }> };

/** GET /api/v1/exam-cell/sessions/{sessionId}/withheld — Whose results are held back, and who else may be. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER", "ADMIN", "PRINCIPAL");
    const p = await params;
    return ok(examWithheldSchema.parse(await withheldView(ctx, p.sessionId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/sessions/[sessionId]/withheld");
  }
}

/** POST /api/v1/exam-cell/sessions/{sessionId}/withheld — One student's result held back, or another reason put to it. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER");
    const p = await params;
    const parsed = examWithholdSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examActionResultSchema.parse(await holdResult(ctx, p.sessionId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/sessions/[sessionId]/withheld");
  }
}

/** DELETE /api/v1/exam-cell/sessions/{sessionId}/withheld — The result released, into the next run. */
export async function DELETE(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER");
    const p = await params;
    const parsed = examReleaseSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examActionResultSchema.parse(await releaseResult(ctx, p.sessionId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/sessions/[sessionId]/withheld");
  }
}
