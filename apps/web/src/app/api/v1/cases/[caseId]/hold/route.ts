import { caseHoldSaveSchema, okSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { caseDoor, setHold } from "@/lib/cases/orders";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

type Params = { params: Promise<{ caseId: string }> };

/** POST /api/v1/cases/{caseId}/hold — Keep the case for a court, the police or a council, or lift that. */
export async function POST(request: Request, { params }: Params) {
  try {
    const person = caseDoor(await requireApiRoles(...SIGNED_IN_STAFF_ROLES));
    const parsed = caseHoldSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const p = await params;
    await setHold(person, p.caseId, parsed.data);
    return ok(okSchema.parse({ ok: true }));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/[caseId]/hold");
  }
}
