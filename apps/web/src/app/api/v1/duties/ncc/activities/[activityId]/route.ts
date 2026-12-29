import { corpsActivityChangeSchema, streamRecordsIdSchema } from "@edulink/contracts";
import { apiInvalid, budget, NOTICE_WRITE_BUDGET, ok, readJson } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { updateCorpsActivity } from "@/lib/corps";

/** POST /api/v1/duties/ncc/activities/{activityId} — correct an activity of the NCC unit, and with it the hours its students have from it (audited duties.corps.change). */
export async function POST(request: Request, { params }: { params: Promise<{ activityId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "FACULTY", "HOD");
    const refused = await budget(`duty-write:${ctx.user.id}`, NOTICE_WRITE_BUDGET.limit, NOTICE_WRITE_BUDGET.windowMs);
    if (refused) return refused;
    const parsed = corpsActivityChangeSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(streamRecordsIdSchema.parse(await updateCorpsActivity(ctx, "NCC", (await params).activityId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/duties/ncc/activities/[activityId]");
  }
}
