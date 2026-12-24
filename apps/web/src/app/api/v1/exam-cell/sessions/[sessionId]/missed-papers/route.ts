import { examActionResultSchema, examMissedPaperBackSchema, examMissedPaperOpenSchema, examMissedPapersQuerySchema, examMissedPapersSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { missedView, openMissedPapers, takeMissedBack } from "@/lib/exam-missed-papers";
import { apiInvalid, ok, readBounded, readJson } from "@/lib/api-v1";
import { readJson as readStoredJson } from "@/lib/json";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ sessionId: string }> };

/** GET /api/v1/exam-cell/sessions/{sessionId}/missed-papers — The term's papers a student was not entered for: those waiting and those opened. */
export async function GET(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER", "ADMIN", "PRINCIPAL");
    const p = await params;
    const parsed = examMissedPapersQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examMissedPapersSchema.parse(await missedView(ctx, p.sessionId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/sessions/[sessionId]/missed-papers");
  }
}

/** POST /api/v1/exam-cell/sessions/{sessionId}/missed-papers — Those still waiting opened as old papers, once the results are out; or one taken back before, again. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER");
    const p = await params;
    // No body at all means all of them. One that cannot be read is refused, since it may have named a single paper.
    const sent = await readBounded(request, 4096);
    const parsed = examMissedPaperOpenSchema.safeParse(sent === "" ? {} : readStoredJson<unknown>(sent, null));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examActionResultSchema.parse(await openMissedPapers(ctx, p.sessionId, parsed.data.paper)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/sessions/[sessionId]/missed-papers");
  }
}

/** DELETE /api/v1/exam-cell/sessions/{sessionId}/missed-papers — One opened by mistake taken back. */
export async function DELETE(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER");
    const p = await params;
    const parsed = examMissedPaperBackSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examActionResultSchema.parse(await takeMissedBack(ctx, p.sessionId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/sessions/[sessionId]/missed-papers");
  }
}
