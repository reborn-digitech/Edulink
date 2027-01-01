import { collegeDateDoneSchema, collegeDatesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { collegeDates, markCollegeDate } from "@/lib/college-dates";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/dates/{dateId}/done — Mark a date done today, or open it again. */
export async function POST(request: Request, { params }: { params: Promise<{ dateId: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const { dateId } = await params;
    const parsed = collegeDateDoneSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await markCollegeDate(ctx, dateId, parsed.data.done);
    return ok(collegeDatesSchema.parse(await collegeDates(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/dates/[dateId]/done");
  }
}
