import { examDifferencesQuerySchema, examDifferencesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { universityDifferences } from "@/lib/exam-university-marks";
import { apiInvalid, ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ sessionId: string }> };

/** GET /api/v1/exam-cell/sessions/{sessionId}/results/differences — Where the university's total or grade is not the one worked out here. */
export async function GET(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER", "ADMIN", "PRINCIPAL");
    const p = await params;
    const parsed = examDifferencesQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examDifferencesSchema.parse(await universityDifferences(ctx, p.sessionId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/sessions/[sessionId]/results/differences");
  }
}
