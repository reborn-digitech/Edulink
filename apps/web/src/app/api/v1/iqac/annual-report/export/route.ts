import { annualReportQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, budget, EXPORT_BUDGET } from "@/lib/api-v1";
import { annualReportFile } from "@/lib/annual-report";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/annual-report/export — The annual report as one PDF: the foreword, the year's figures and the parts that are in (audited). */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    const parsed = annualReportQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const refused = await budget(`export:${ctx.user.id}`, EXPORT_BUDGET.limit, EXPORT_BUDGET.windowMs);
    if (refused) return refused;
    const file = await annualReportFile(ctx, parsed.data);
    return new Response(new Uint8Array(file.pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${file.filename}"`, "cache-control": "private, no-store" } });
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/annual-report/export");
  }
}
