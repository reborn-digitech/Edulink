import { pointCloseSchema, pointSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { closePoint, POINT_WRITERS } from "@/lib/approval-points";
import { moduleFailure } from "@/lib/rule-refusal";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";

type Params = { params: Promise<{ pointId: string }> };

/** POST /api/v1/approvals/points/{pointId}/close — Accepted, asked again (the next attempt is answered back) or no longer asked. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles(...POINT_WRITERS);
    const { pointId } = await params;
    const parsed = pointCloseSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(pointSchema.parse(await closePoint(ctx, pointId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals/points/[pointId]/close");
  }
}
