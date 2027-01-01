import { requireApiRoles } from "@/lib/api-roles";
import { committeeReportPaper } from "@/lib/committee-reports";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** GET /api/v1/committees/reports/{reportId}/file — The copy sent or the acknowledgement. Held in no cache and reached by no other door. */
export async function GET(_request: Request, { params }: { params: Promise<{ reportId: string }> }) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const file = await committeeReportPaper(ctx, (await params).reportId);
    return new Response(new Uint8Array(file.bytes), {
      headers: { "Content-Type": file.mime, "Content-Length": String(file.bytes.byteLength), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline", "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox" },
    });
  } catch (error) {
    return moduleFailure(error, "api/v1/committees/reports/[reportId]/file");
  }
}
