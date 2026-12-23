import { gradeCardsClassSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { gradeCardsForPdf } from "@/lib/exam-cell-after";
import { renderExamDocumentsPdf } from "@/lib/exam-cell-pdf";
import { cardOrigin } from "@/lib/id-card";
import { getT } from "@/lib/i18n/server";
import { apiInvalid, budget, PDF_BUDGET } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/exam-cell/grade-cards/pdf?sessionId=&divisionId= — A class's standing grade cards in one PDF (application/pdf). */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER", "ADMIN", "PRINCIPAL");
    const parsed = gradeCardsClassSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const refused = await budget(`pdf:${ctx.user.id}`, PDF_BUDGET.limit, PDF_BUDGET.windowMs);
    if (refused) return refused;
    const found = await gradeCardsForPdf(ctx, parsed.data);
    const bytes = await renderExamDocumentsPdf(found.cards, await getT(), cardOrigin(request.url));
    const name = `grade-cards-${found.className}-${found.sessionName}`.replace(/[^\w-]+/g, "-");
    return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${name}.pdf"`, "cache-control": "private, no-store" } });
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/grade-cards/pdf");
  }
}
