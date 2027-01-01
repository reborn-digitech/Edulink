import { postsExportQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, budget, EXPORT_BUDGET } from "@/lib/api-v1";
import { exportResponse } from "@/lib/export-file";
import { moduleFailure } from "@/lib/rule-refusal";
import { postsSheet } from "@/lib/staff-posts";

/** GET /api/v1/staff/posts/export — The register, or its counts by category, as CSV or a workbook (audited). */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "IQAC");
    const parsed = postsExportQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const refused = await budget(`export:${ctx.user.id}`, EXPORT_BUDGET.limit, EXPORT_BUDGET.windowMs);
    if (refused) return refused;
    return await exportResponse(request, await postsSheet(ctx, parsed.data));
  } catch (error) {
    return moduleFailure(error, "api/v1/staff/posts/export");
  }
}
