import { COMMITTEE_STAFF_ROLES, grievanceBenchSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { grievanceBench } from "@/lib/grievance-committee";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/grievances/committee — The students' complaints that a sitting member of the grievance committee works, none that is about them. */
export async function GET() {
  try {
    const ctx = await requireApiRoles(...COMMITTEE_STAFF_ROLES);
    return ok(grievanceBenchSchema.parse(await grievanceBench(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/grievances/committee");
  }
}
