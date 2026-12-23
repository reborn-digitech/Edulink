import { approvalsExportQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, budget, EXPORT_BUDGET } from "@/lib/api-v1";
import { approvalsSheet } from "@/lib/approvals";
import { exportResponse } from "@/lib/export-file";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/approvals/export — The register as searched, or the seats by programme and session, as CSV or a workbook (audited). */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "IQAC", "PRINCIPAL");
    const parsed = approvalsExportQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const refused = await budget(`export:${ctx.user.id}`, EXPORT_BUDGET.limit, EXPORT_BUDGET.windowMs);
    if (refused) return refused;
    return await exportResponse(request, await approvalsSheet(ctx, parsed.data));
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals/export");
  }
}
