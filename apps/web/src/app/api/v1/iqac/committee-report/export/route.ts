import { qualityPlanQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, budget, EXPORT_BUDGET } from "@/lib/api-v1";
import { committeeReportFile } from "@/lib/development-committee";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/committee-report/export — The committee's report as a PDF (audited). */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    const parsed = qualityPlanQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const refused = await budget(`export:${ctx.user.id}`, EXPORT_BUDGET.limit, EXPORT_BUDGET.windowMs);
    if (refused) return refused;
    const file = await committeeReportFile(ctx, parsed.data);
    return new Response(new Uint8Array(file.pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${file.filename}"`, "cache-control": "private, no-store" } });
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/committee-report/export");
  }
}
