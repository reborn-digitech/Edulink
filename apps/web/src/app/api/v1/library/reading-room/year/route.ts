import { readingRoomYearQuerySchema, readingRoomYearSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { readingRoomYear } from "@/lib/college-campus";
import { apiInvalid, ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/library/reading-room/year?year= — A college's year in the reading room, by month: counts, no names. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("LIBRARIAN", "ADMIN", "PRINCIPAL", "IQAC");
    const parsed = readingRoomYearQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(readingRoomYearSchema.parse(await readingRoomYear(ctx, parsed.data.year)));
  } catch (error) {
    return moduleFailure(error, "api/v1/library/reading-room/year");
  }
}
