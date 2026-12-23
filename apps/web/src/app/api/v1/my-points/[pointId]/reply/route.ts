import { myPointSchema, pointReplySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { POINT_STAFF, replyToPoint } from "@/lib/approval-points";
import { moduleFailure } from "@/lib/rule-refusal";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";

type Params = { params: Promise<{ pointId: string }> };

/** POST /api/v1/my-points/{pointId}/reply — The reply of the person named, with a paper they have just uploaded. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles(...POINT_STAFF);
    const { pointId } = await params;
    const parsed = pointReplySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(myPointSchema.parse(await replyToPoint(ctx, pointId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/my-points/[pointId]/reply");
  }
}
