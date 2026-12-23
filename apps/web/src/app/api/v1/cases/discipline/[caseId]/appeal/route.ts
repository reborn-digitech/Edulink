import { okSchema, partyAppealSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { appealDiscipline } from "@/lib/cases/discipline";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/cases/discipline/{caseId}/appeal — The student's appeal against their punishment. */
export async function POST(request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  try {
    const ctx = await requireApiRoles("STUDENT");
    const parsed = partyAppealSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await appealDiscipline(ctx, (await params).caseId, parsed.data);
    return ok(okSchema.parse({ ok: true }));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/discipline/[caseId]/appeal");
  }
}
