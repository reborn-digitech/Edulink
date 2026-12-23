import { approvalSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { oneApproval } from "@/lib/approvals";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ approvalId: string }> };

/** GET /api/v1/approvals/{approvalId} — One letter, certificate or application of the register. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("ADMIN", "IQAC", "PRINCIPAL");
    return ok(approvalSchema.parse(await oneApproval(ctx, (await params).approvalId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals/[approvalId]");
  }
}
