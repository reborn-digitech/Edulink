import { partyReplySchema, partyCasesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { replyToCase, PARTY_ROLES, partyCases } from "@/lib/cases/party";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/voice/cases/{caseId}/reply — The person complained of answers the complaint, or the notice to show cause. */
export async function POST(request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  try {
    const ctx = await requireApiRoles(...PARTY_ROLES);
    const { caseId } = await params;
    const parsed = partyReplySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await replyToCase(ctx, caseId, parsed.data);
    return ok(partyCasesSchema.parse(await partyCases(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/voice/cases/[caseId]/reply");
  }
}
