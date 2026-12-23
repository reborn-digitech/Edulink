import { committeesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { removeCommittee } from "@/lib/iqac";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/committees/{committeeId}/remove — The office removes a committee that has no meeting on record. */
export async function POST(_request: Request, { params }: { params: Promise<{ committeeId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const p = await params;
    return ok(committeesSchema.parse(await removeCommittee(ctx, p.committeeId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/committees/[committeeId]/remove");
  }
}
