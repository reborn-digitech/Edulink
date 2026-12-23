import { committeeChangeSchema, committeesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { changeCommittee } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/committees/{committeeId} — The office changes a committee's name, and the members of one that works no cases. */
export async function POST(request: Request, { params }: { params: Promise<{ committeeId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const p = await params;
    const parsed = committeeChangeSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(committeesSchema.parse(await changeCommittee(ctx, p.committeeId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/committees/[committeeId]");
  }
}
