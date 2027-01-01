import { myActionsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { POINT_STAFF } from "@/lib/approval-points";
import { ok } from "@/lib/api-v1";
import { myActions } from "@/lib/quality-plan";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/my-actions — The goals and the findings that name the reader, and no other. */
export async function GET() {
  try {
    const ctx = await requireApiRoles(...POINT_STAFF);
    return ok(myActionsSchema.parse(await myActions(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/my-actions");
  }
}
