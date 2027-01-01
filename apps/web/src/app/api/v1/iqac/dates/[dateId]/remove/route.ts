import { collegeDatesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { collegeDates, removeCollegeDate } from "@/lib/college-dates";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/dates/{dateId}/remove — Take a date off the list. */
export async function POST(_request: Request, { params }: { params: Promise<{ dateId: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    await removeCollegeDate(ctx, (await params).dateId);
    return ok(collegeDatesSchema.parse(await collegeDates(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/dates/[dateId]/remove");
  }
}
