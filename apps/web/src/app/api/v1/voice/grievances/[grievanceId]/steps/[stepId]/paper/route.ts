import { COMMITTEE_STAFF_ROLES } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { grievanceStepPaper } from "@/lib/iqac";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/voice/grievances/{grievanceId}/steps/{stepId}/paper — The paper of one step of an ordinary complaint. Held in no cache and reached by no other door. */
export async function GET(_request: Request, { params }: { params: Promise<{ grievanceId: string; stepId: string }> }) {
  try {
    const ctx = await requireApiRoles(...COMMITTEE_STAFF_ROLES, "STUDENT");
    const { grievanceId, stepId } = await params;
    const file = await grievanceStepPaper(ctx, grievanceId, stepId);
    return new Response(new Uint8Array(file.bytes), {
      headers: { "Content-Type": file.mime, "Content-Length": String(file.bytes.byteLength), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline", "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox" },
    });
  } catch (error) {
    return moduleFailure(error, "api/v1/voice/grievances/[grievanceId]/steps/[stepId]/paper");
  }
}
