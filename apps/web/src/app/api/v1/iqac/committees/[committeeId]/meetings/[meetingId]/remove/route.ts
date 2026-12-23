import { COMMITTEE_STAFF_ROLES, committeesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { removeMeeting } from "@/lib/iqac";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/committees/{committeeId}/meetings/{meetingId}/remove — Remove a meeting entered twice or by mistake: the office any committee's, the IQAC its own cell's, a sitting member of the internal or anti-ragging committee their own. */
export async function POST(_request: Request, { params }: { params: Promise<{ committeeId: string; meetingId: string }> }) {
  try {
    const ctx = await requireApiRoles(...COMMITTEE_STAFF_ROLES);
    const p = await params;
    return ok(committeesSchema.parse(await removeMeeting(ctx, p.committeeId, p.meetingId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/committees/[committeeId]/meetings/[meetingId]/remove");
  }
}
