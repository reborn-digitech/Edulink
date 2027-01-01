import { COMMITTEE_STAFF_ROLES, grievanceBenchActionSchema, grievanceBenchSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { workAsCommittee } from "@/lib/grievance-committee";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/grievances/{grievanceId}/committee — A member asks the student, gives notice of a hearing, enters who heard it, or makes the committee's report. */
export async function POST(request: Request, { params }: { params: Promise<{ grievanceId: string }> }) {
  try {
    const ctx = await requireApiRoles(...COMMITTEE_STAFF_ROLES);
    const { grievanceId } = await params;
    const parsed = grievanceBenchActionSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(grievanceBenchSchema.parse(await workAsCommittee(ctx, grievanceId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/grievances/[grievanceId]/committee");
  }
}
