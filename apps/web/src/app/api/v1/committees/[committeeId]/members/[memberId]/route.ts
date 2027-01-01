import { committeeMemberChangeSchema, committeesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { changeCommitteeMember } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/committees/{committeeId}/members/{memberId} — The office corrects a member of a committee that works no cases. */
export async function POST(request: Request, { params }: { params: Promise<{ committeeId: string; memberId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const p = await params;
    const parsed = committeeMemberChangeSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(committeesSchema.parse(await changeCommitteeMember(ctx, p.committeeId, p.memberId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/committees/[committeeId]/members/[memberId]");
  }
}
