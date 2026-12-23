import { aicteSheetExportQuerySchema } from "@edulink/contracts";
import { aicteSheetFile } from "@/lib/aicte-sheet";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, budget, EXPORT_BUDGET } from "@/lib/api-v1";
import { exportResponse } from "@/lib/export-file";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/approvals/aicte/export — The working sheet as a PDF, a CSV or a workbook (audited). */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "IQAC", "PRINCIPAL");
    const query = aicteSheetExportQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return apiInvalid(query);
    const refused = await budget(`export:${ctx.user.id}`, EXPORT_BUDGET.limit, EXPORT_BUDGET.windowMs);
    if (refused) return refused;
    const file = await aicteSheetFile(ctx, query.data);
    if ("csv" in file) return await exportResponse(request, file);
    return new Response(new Uint8Array(file.pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${file.filename}"`, "cache-control": "private, no-store" } });
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals/aicte/export");
  }
}
