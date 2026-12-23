import { okSchema, partyReplySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { replyDiscipline } from "@/lib/cases/discipline";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/cases/discipline/{caseId}/reply — The student's answer to the notice. */
export async function POST(request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  try {
    const ctx = await requireApiRoles("STUDENT");
    const parsed = partyReplySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await replyDiscipline(ctx, (await params).caseId, parsed.data);
    return ok(okSchema.parse({ ok: true }));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/discipline/[caseId]/reply");
  }
}
