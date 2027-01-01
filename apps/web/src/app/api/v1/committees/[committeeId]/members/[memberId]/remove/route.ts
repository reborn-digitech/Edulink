import { committeeMemberLeaveSchema, committeesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { removeCommitteeMember } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/committees/{committeeId}/members/{memberId}/remove — The office takes off a member who was entered by mistake. */
export async function POST(request: Request, { params }: { params: Promise<{ committeeId: string; memberId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const p = await params;
    const parsed = committeeMemberLeaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(committeesSchema.parse(await removeCommitteeMember(ctx, p.committeeId, p.memberId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/committees/[committeeId]/members/[memberId]/remove");
  }
}
