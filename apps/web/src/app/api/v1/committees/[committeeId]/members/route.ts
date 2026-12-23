import { committeeMemberPickSchema, committeesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { pickMember } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/committees/{committeeId}/members — The office adds a member to the internal or the anti-ragging committee. */
export async function POST(request: Request, { params }: { params: Promise<{ committeeId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const p = await params;
    const parsed = committeeMemberPickSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(committeesSchema.parse(await pickMember(ctx, p.committeeId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/committees/[committeeId]/members");
  }
}
