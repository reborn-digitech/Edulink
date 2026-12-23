import { caseAppealResultSchema, okSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { caseDoor, enterAppealResult } from "@/lib/cases/orders";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

type Params = { params: Promise<{ caseId: string }> };

/** POST /api/v1/cases/{caseId}/appeals/result — The result of an appeal. */
export async function POST(request: Request, { params }: Params) {
  try {
    const person = caseDoor(await requireApiRoles(...SIGNED_IN_STAFF_ROLES));
    const parsed = caseAppealResultSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const p = await params;
    await enterAppealResult(person, p.caseId, parsed.data);
    return ok(okSchema.parse({ ok: true }));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/[caseId]/appeals/result");
  }
}
