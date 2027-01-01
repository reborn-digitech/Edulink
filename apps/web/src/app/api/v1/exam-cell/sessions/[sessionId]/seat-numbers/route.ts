import { examSeatNumbersResultSchema, examSeatNumbersSchema } from "@edulink/contracts";
import { afterResponse } from "@/lib/after-response";
import { requireApiRoles } from "@/lib/api-roles";
import { saveSeatNumbers } from "@/lib/exam-seat-numbers";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ sessionId: string }> };

/** POST /api/v1/exam-cell/sessions/{sessionId}/seat-numbers — The university's seat numbers, pasted by PRN. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER");
    const p = await params;
    const parsed = examSeatNumbersSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examSeatNumbersResultSchema.parse(await saveSeatNumbers(ctx, p.sessionId, parsed.data.text, { defer: afterResponse("exam.seatNumbers") })));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/sessions/[sessionId]/seat-numbers");
  }
}
