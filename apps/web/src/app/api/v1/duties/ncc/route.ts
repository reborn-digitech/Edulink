import { activityYearQuerySchema, corpsDeskSchema } from "@edulink/contracts";
import { apiInvalid, ok } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { corpsDesk } from "@/lib/corps";

/** GET /api/v1/duties/ncc — the NCC officer's desk: the unit's students, its activities and hours in this year, or in the one `year` asks for. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "FACULTY", "HOD");
    const parsed = activityYearQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(corpsDeskSchema.parse(await corpsDesk(ctx, "NCC", parsed.data.year)));
  } catch (error) {
    return moduleFailure(error, "api/v1/duties/ncc");
  }
}
