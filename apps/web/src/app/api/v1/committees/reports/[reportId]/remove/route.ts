import { committeeReportsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { committeeReports, removeCommitteeReport } from "@/lib/committee-reports";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** POST /api/v1/committees/reports/{reportId}/remove — A report recorded for the wrong period taken off. */
export async function POST(_request: Request, { params }: { params: Promise<{ reportId: string }> }) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    await removeCommitteeReport(ctx, (await params).reportId);
    return ok(committeeReportsSchema.parse(await committeeReports(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/committees/reports/[reportId]/remove");
  }
}
