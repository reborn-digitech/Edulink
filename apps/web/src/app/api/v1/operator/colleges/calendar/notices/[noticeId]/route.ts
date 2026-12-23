import { okSchema } from "@edulink/contracts";
import { AccessError, requireApiOperator } from "@/lib/tenancy";
import { apiFailure, ok } from "@/lib/api-v1";
import { removeRegulatorNotice } from "@/lib/operator-college";

/** DELETE /api/v1/operator/colleges/calendar/notices/{noticeId} — take a notice away: the usual window stands again for every college; audited superuser.regulator.noticeRemove. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ noticeId: string }> }) {
  try {
    const ctx = await requireApiOperator();
    const result = await removeRegulatorNotice(ctx, (await params).noticeId);
    if (!result.ok) throw new AccessError(result.errorKey, "NOT_FOUND");
    return ok(okSchema.parse({ ok: true }));
  } catch (error) {
    return apiFailure(error, "api/v1/operator/colleges/calendar/notices/[noticeId]");
  }
}
