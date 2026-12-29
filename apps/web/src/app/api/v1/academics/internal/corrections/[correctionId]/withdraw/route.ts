import { academicsChangedResultSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { withdrawInternalCorrection } from "@/lib/internal-corrections";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ correctionId: string }> };

/** POST /api/v1/academics/internal/corrections/{correctionId}/withdraw — Whoever asked takes the request back while nobody has answered it. */
export async function POST(_request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD");
    const p = await params;
    return ok(academicsChangedResultSchema.parse(await withdrawInternalCorrection(ctx, p.correctionId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/internal/corrections/[correctionId]/withdraw");
  }
}
