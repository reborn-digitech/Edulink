import { myPointsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { myPoints, POINT_STAFF } from "@/lib/approval-points";
import { moduleFailure } from "@/lib/rule-refusal";
import { ok } from "@/lib/api-v1";

/** GET /api/v1/my-points — The open points that name the reader, each with its letter and no other. */
export async function GET() {
  try {
    const ctx = await requireApiRoles(...POINT_STAFF);
    return ok(myPointsSchema.parse(await myPoints(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/my-points");
  }
}
