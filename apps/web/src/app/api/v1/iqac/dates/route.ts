import { collegeDateSaveSchema, collegeDatesQuerySchema, collegeDatesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { collegeDates, saveCollegeDate } from "@/lib/college-dates";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/dates — The councils' windows by their notices, and the college's own dates with who sees to each. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    const parsed = collegeDatesQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(collegeDatesSchema.parse(await collegeDates(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/dates");
  }
}

/** POST /api/v1/iqac/dates — Write a date of the college's own, or put one right by its id. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = collegeDateSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await saveCollegeDate(ctx, parsed.data);
    return ok(collegeDatesSchema.parse(await collegeDates(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/dates");
  }
}
