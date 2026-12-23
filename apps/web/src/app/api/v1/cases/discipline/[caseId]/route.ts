import { caseDetailSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { disciplineDetail } from "@/lib/cases/discipline";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/cases/discipline/{caseId} — One matter of discipline; the opening is written down before it is answered. */
export async function GET(_request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    return ok(caseDetailSchema.parse(await disciplineDetail(ctx, (await params).caseId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/discipline/[caseId]");
  }
}
