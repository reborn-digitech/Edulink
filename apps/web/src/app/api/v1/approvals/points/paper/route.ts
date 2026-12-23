import { pointsPaperQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { pointsPaper, POINT_READERS } from "@/lib/approval-points";
import { moduleFailure } from "@/lib/rule-refusal";
import { apiInvalid, budget, EXPORT_BUDGET } from "@/lib/api-v1";

/** GET /api/v1/approvals/points/paper?approvalId= — The points of one letter with their replies, as a PDF for the affidavit. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles(...POINT_READERS);
    const query = pointsPaperQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return apiInvalid(query);
    const refused = await budget(`export:${ctx.user.id}`, EXPORT_BUDGET.limit, EXPORT_BUDGET.windowMs);
    if (refused) return refused;
    const paper = await pointsPaper(ctx, query.data.approvalId);
    return new Response(new Uint8Array(paper.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${paper.filename}"`, "cache-control": "private, no-store" } });
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals/points/paper");
  }
}
