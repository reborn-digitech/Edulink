import { appraisalRoundStepSchema, okSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { stepRound } from "@/lib/appraisal-rounds";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/appraisal-rounds/{roundId} — Close a round, open it again, or remove one that nobody has written in. */
export async function POST(request: Request, { params }: { params: Promise<{ roundId: string }> }) {
  try {
    const ctx = await requireApiRoles("PRINCIPAL");
    const parsed = appraisalRoundStepSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await stepRound(ctx, (await params).roundId, parsed.data.step);
    return ok(okSchema.parse({ ok: true }));
  } catch (error) {
    return moduleFailure(error, "api/v1/appraisal-rounds/[roundId]");
  }
}
