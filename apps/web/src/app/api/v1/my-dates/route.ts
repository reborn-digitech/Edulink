import { myDatesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { POINT_STAFF } from "@/lib/approval-points";
import { myDates } from "@/lib/college-dates";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/my-dates — The college's own dates that name the reader, and no other. */
export async function GET() {
  try {
    const ctx = await requireApiRoles(...POINT_STAFF);
    return ok(myDatesSchema.parse(await myDates(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/my-dates");
  }
}
