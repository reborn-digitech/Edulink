import { readingRoomYearExportQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { readingRoomYearFile } from "@/lib/college-campus";
import { apiInvalid, budget, EXPORT_BUDGET } from "@/lib/api-v1";
import { exportResponse } from "@/lib/export-file";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/library/reading-room/year/export?year=&format= — The same as a CSV or a workbook (audited). */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("LIBRARIAN", "ADMIN", "PRINCIPAL", "IQAC");
    const parsed = readingRoomYearExportQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const refused = await budget(`export:${ctx.user.id}`, EXPORT_BUDGET.limit, EXPORT_BUDGET.windowMs);
    if (refused) return refused;
    return await exportResponse(request, await readingRoomYearFile(ctx, parsed.data.year));
  } catch (error) {
    return moduleFailure(error, "api/v1/library/reading-room/year/export");
  }
}
