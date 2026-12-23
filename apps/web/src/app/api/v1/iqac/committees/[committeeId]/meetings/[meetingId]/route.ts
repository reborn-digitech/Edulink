import { COMMITTEE_STAFF_ROLES, committeeMeetingChangeSchema, committeesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { changeMeeting } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/committees/{committeeId}/meetings/{meetingId} — Put a meeting right, its minutes too: the office any committee's, the IQAC its own cell's, a sitting member of the internal or anti-ragging committee their own. */
export async function POST(request: Request, { params }: { params: Promise<{ committeeId: string; meetingId: string }> }) {
  try {
    const ctx = await requireApiRoles(...COMMITTEE_STAFF_ROLES);
    const p = await params;
    const parsed = committeeMeetingChangeSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(committeesSchema.parse(await changeMeeting(ctx, p.committeeId, p.meetingId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/committees/[committeeId]/meetings/[meetingId]");
  }
}
