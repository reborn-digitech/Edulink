import { streamRecordsIdSchema } from "@edulink/contracts";
import { budget, NOTICE_WRITE_BUDGET, ok } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { removeCorpsActivity } from "@/lib/corps";

/** POST /api/v1/duties/nss/activities/{activityId}/remove — take off an activity of the NSS unit entered wrongly, with the hours it gave (audited duties.corps.remove). */
export async function POST(_request: Request, { params }: { params: Promise<{ activityId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "FACULTY", "HOD");
    const refused = await budget(`duty-write:${ctx.user.id}`, NOTICE_WRITE_BUDGET.limit, NOTICE_WRITE_BUDGET.windowMs);
    if (refused) return refused;
    return ok(streamRecordsIdSchema.parse(await removeCorpsActivity(ctx, "NSS", (await params).activityId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/duties/nss/activities/[activityId]/remove");
  }
}
