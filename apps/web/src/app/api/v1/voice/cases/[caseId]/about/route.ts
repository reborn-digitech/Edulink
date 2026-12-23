import { caseAboutSchema, partyCasesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { answerMyAbout, PARTY_ROLES, partyCases } from "@/lib/cases/party";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/voice/cases/{caseId}/about — Whoever complained says whom it is about; from then on the committee reads it. */
export async function POST(request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  try {
    const ctx = await requireApiRoles(...PARTY_ROLES);
    const { caseId } = await params;
    const parsed = caseAboutSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await answerMyAbout(ctx, caseId, parsed.data);
    return ok(partyCasesSchema.parse(await partyCases(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/voice/cases/[caseId]/about");
  }
}
