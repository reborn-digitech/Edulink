import { examSheetQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { attendanceSheetData } from "@/lib/exam-cell-after";
import { renderAttendanceSheetPdf, renderPackingSlipPdf } from "@/lib/exam-cell-pdf";
import { getT } from "@/lib/i18n/server";
import { apiInvalid, budget, PDF_BUDGET } from "@/lib/api-v1";
import { moduleFailure, RuleRefusal } from "@/lib/rule-refusal";

type Params = { params: Promise<{ examRoomId: string }> };

/** GET /api/v1/exam-cell/rooms/{examRoomId}/sheet — A hall's attendance sheet for its paper as a PDF (application/pdf); `?slip=1` the closed hall's packing slip. */
export async function GET(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER", "ADMIN", "PRINCIPAL", "FACULTY", "HOD");
    const p = await params;
    const parsed = examSheetQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const slip = parsed.data.slip === "1";
    const refused = await budget(`pdf:${ctx.user.id}`, PDF_BUDGET.limit, PDF_BUDGET.windowMs);
    if (refused) return refused;
    const doc = await attendanceSheetData(ctx, p.examRoomId);
    if (slip && !doc.room.closedAt) throw new RuleRefusal("examCell.refuseSlipOpen", 409);
    const bytes = await (slip ? renderPackingSlipPdf : renderAttendanceSheetPdf)(doc, await getT());
    return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${`${slip ? "packing-slip" : "attendance"}-${doc.room.schedule.courseCode}-${doc.room.name}.pdf`.replace(/[^\w.-]+/g, "-")}"`, "cache-control": "private, no-store" } });
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/rooms/[examRoomId]/sheet");
  }
}
