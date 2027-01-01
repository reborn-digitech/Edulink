import { courseHoursQuerySchema, courseHoursSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { courseHours } from "@/lib/academics-hours";
import { apiInvalid, ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/academics/hours — the hours held in a term's courses against the hours prescribed for them. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD", "ADMIN", "PRINCIPAL");
    const parsed = courseHoursQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(courseHoursSchema.parse(await courseHours(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/hours");
  }
}
