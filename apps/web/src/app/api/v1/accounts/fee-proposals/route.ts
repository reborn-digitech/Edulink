import { feeProposalQuerySchema, feeProposalSavedSchema, feeProposalSaveSchema, feeProposalSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { feeProposal, saveFeeProposal } from "@/lib/fee-proposal";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/accounts/fee-proposals — one session's proposal to the State's fee authority: its days, amounts by course, cost sheet and student numbers, and what came of it. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ACCOUNTS", "ADMIN", "PRINCIPAL");
    const parsed = feeProposalQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(feeProposalSchema.parse(await feeProposal(ctx, parsed.data.year)));
  } catch (error) {
    return moduleFailure(error, "api/v1/accounts/fee-proposals");
  }
}

/** POST /api/v1/accounts/fee-proposals — one part of a session's proposal, or its final order written on the session's fee structures. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ACCOUNTS", "ADMIN");
    const parsed = feeProposalSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(feeProposalSavedSchema.parse(await saveFeeProposal(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/accounts/fee-proposals");
  }
}
