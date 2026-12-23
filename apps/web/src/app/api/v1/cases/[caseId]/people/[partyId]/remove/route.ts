import { casePersonRemoveSchema, caseWrittenSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { removePerson } from "@/lib/cases/work";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** POST /api/v1/cases/{caseId}/people/{partyId}/remove — Somebody entered by mistake, taken off the case with the reason. */
export async function POST(request: Request, { params }: { params: Promise<{ caseId: string; partyId: string }> }) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const p = await params;
    const parsed = casePersonRemoveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(caseWrittenSchema.parse(await removePerson(ctx, p.caseId, p.partyId, parsed.data.reason)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/[caseId]/people/[partyId]/remove");
  }
}
