import { examActionResultSchema, examResultDelaySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveResultDelay } from "@/lib/exam-result-days";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ sessionId: string }> };

/** POST /api/v1/exam-cell/sessions/{sessionId}/result-delay — Why the result came late, in words that name no student. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER");
    const p = await params;
    const parsed = examResultDelaySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examActionResultSchema.parse(await saveResultDelay(ctx, p.sessionId, parsed.data.reason)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/sessions/[sessionId]/result-delay");
  }
}
