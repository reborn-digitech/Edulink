import { myActionReportSchema, myActionsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { POINT_STAFF } from "@/lib/approval-points";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { myActions, reportMyAction } from "@/lib/quality-plan";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/my-actions/{actionId}/report — The person named says what was done, with a paper. */
export async function POST(request: Request, { params }: { params: Promise<{ actionId: string }> }) {
  try {
    const ctx = await requireApiRoles(...POINT_STAFF);
    const { actionId } = await params;
    const parsed = myActionReportSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await reportMyAction(ctx, actionId, parsed.data);
    return ok(myActionsSchema.parse(await myActions(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/my-actions/[actionId]/report");
  }
}
