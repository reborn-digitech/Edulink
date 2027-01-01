import { collegeDateDoneSchema, myDatesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { POINT_STAFF } from "@/lib/approval-points";
import { markMyDate, myDates } from "@/lib/college-dates";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/my-dates/{dateId}/done — The person named marks their date done today, or opens it again. */
export async function POST(request: Request, { params }: { params: Promise<{ dateId: string }> }) {
  try {
    const ctx = await requireApiRoles(...POINT_STAFF);
    const { dateId } = await params;
    const parsed = collegeDateDoneSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await markMyDate(ctx, dateId, parsed.data.done);
    return ok(myDatesSchema.parse(await myDates(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/my-dates/[dateId]/done");
  }
}
