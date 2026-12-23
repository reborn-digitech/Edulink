import { pointChangeSchema, pointSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { changePoint, POINT_WRITERS } from "@/lib/approval-points";
import { moduleFailure } from "@/lib/rule-refusal";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";

type Params = { params: Promise<{ pointId: string }> };

/** POST /api/v1/approvals/points/{pointId} — The words, the last day or the person of an open point. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles(...POINT_WRITERS);
    const { pointId } = await params;
    const parsed = pointChangeSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(pointSchema.parse(await changePoint(ctx, pointId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals/points/[pointId]");
  }
}
