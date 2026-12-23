import { approvalSchema, approvalWithdrawSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { withdrawApproval } from "@/lib/approvals";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ approvalId: string }> };

/** POST /api/v1/approvals/{approvalId}/withdraw — A wrong entry taken back with its reason; it is never deleted. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("ADMIN", "IQAC");
    const parsed = approvalWithdrawSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(approvalSchema.parse(await withdrawApproval(ctx, (await params).approvalId, parsed.data.reason)));
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals/[approvalId]/withdraw");
  }
}
