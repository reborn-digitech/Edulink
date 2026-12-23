import { casePersonAddSchema, caseWrittenSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { addPerson } from "@/lib/cases/work";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** POST /api/v1/cases/{caseId}/people — One more person in the case; a member of the committee who is named is shut out at once. */
export async function POST(request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const p = await params;
    const parsed = casePersonAddSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(caseWrittenSchema.parse(await addPerson(ctx, p.caseId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/[caseId]/people");
  }
}
