import { iqacPredictorSchema, iqacYearlyAnswerSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { writeYearlyAnswer } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/cycles/{cycleId}/yearly/{metricCode} — Write a described question of the yearly report that has no place among the cycle's metrics: the answer and its evidence, no score. */
export async function POST(request: Request, { params }: { params: Promise<{ cycleId: string; metricCode: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC");
    const p = await params;
    const parsed = iqacYearlyAnswerSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(iqacPredictorSchema.parse(await writeYearlyAnswer(ctx, p.cycleId, p.metricCode, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/cycles/[cycleId]/yearly/[metricCode]");
  }
}
