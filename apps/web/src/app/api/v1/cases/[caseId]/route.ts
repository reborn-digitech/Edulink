import { caseDetailSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { caseDetail } from "@/lib/cases/work";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** GET /api/v1/cases/{caseId} — One case; the opening is written down before it is answered. */
export async function GET(_request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    return ok(caseDetailSchema.parse(await caseDetail(ctx, (await params).caseId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/[caseId]");
  }
}
