import { casePrintQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, budget, PDF_BUDGET } from "@/lib/api-v1";
import { casePaper } from "@/lib/cases/papers";
import { getLocale } from "@/lib/i18n/server";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** GET /api/v1/cases/{caseId}/print?paper=&about=&to=&language= — One paper of a case as a PDF; the opening is written down as a print first, each time. */
export async function GET(request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const parsed = casePrintQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const refused = await budget(`pdf:${ctx.user.id}`, PDF_BUDGET.limit, PDF_BUDGET.windowMs);
    if (refused) return refused;
    const paper = await casePaper(ctx, (await params).caseId, parsed.data, parsed.data.language ?? (await getLocale()));
    return new Response(new Uint8Array(paper.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${paper.filename}"`, "cache-control": "private, no-store" } });
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/[caseId]/print");
  }
}
