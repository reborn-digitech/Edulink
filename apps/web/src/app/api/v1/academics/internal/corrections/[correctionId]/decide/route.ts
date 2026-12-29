import { academicsChangedResultSchema, internalCorrectionDecideSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { decideInternalCorrection } from "@/lib/internal-corrections";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ correctionId: string }> };

/** POST /api/v1/academics/internal/corrections/{correctionId}/decide — A second person agrees to a correction of an internal mark, or refuses it. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("HOD", "EXAM_CONTROLLER", "PRINCIPAL");
    const p = await params;
    const parsed = internalCorrectionDecideSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(academicsChangedResultSchema.parse(await decideInternalCorrection(ctx, p.correctionId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/internal/corrections/[correctionId]/decide");
  }
}
