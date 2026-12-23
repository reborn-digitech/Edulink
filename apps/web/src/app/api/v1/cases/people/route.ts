import { casePeopleFindSchema, casePeopleFoundSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { findPeople } from "@/lib/cases/work";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** POST /api/v1/cases/people — The college's accounts by name, to say whom a complaint is about. A POST, so that no name stands in an address. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const parsed = casePeopleFindSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(casePeopleFoundSchema.parse(await findPeople(ctx, parsed.data.q)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/people");
  }
}
