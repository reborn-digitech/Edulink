import { malpracticeReportSchema, malpracticeReportedSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { reportMalpractice } from "@/lib/exam-unfair";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ sessionId: string }> };

/** POST /api/v1/exam-cell/sessions/{sessionId}/malpractice — Record a case of unfair means at a paper, or open one from a flying squad's visit. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER");
    const p = await params;
    const parsed = malpracticeReportSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const b = parsed.data;
    return ok(malpracticeReportedSchema.parse(await reportMalpractice(ctx, p.sessionId, b)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/sessions/[sessionId]/malpractice");
  }
}
