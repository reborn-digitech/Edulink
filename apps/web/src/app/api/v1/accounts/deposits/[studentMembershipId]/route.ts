import { depositReturnBodySchema, depositReturnResultSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { recordDepositReturn } from "@/lib/deposits";
import { apiFailure, apiInvalid, ok, readJson } from "@/lib/api-v1";

type Params = { params: Promise<{ studentMembershipId: string }> };

/** POST /api/v1/accounts/deposits/{studentMembershipId} — The return of a leaver's caution deposit: the day and the bank's reference. No money moves. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("ACCOUNTS", "ADMIN");
    const { studentMembershipId } = await params;
    const parsed = depositReturnBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(depositReturnResultSchema.parse(await recordDepositReturn(ctx, studentMembershipId, parsed.data)));
  } catch (error) {
    return apiFailure(error, "api/v1/accounts/deposits/[studentMembershipId]");
  }
}
