import { accreditationHistorySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { removeAccreditation } from "@/lib/accreditation-history";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/history/{recordId}/remove — Take an entry and its certificate off the history. */
export async function POST(_request: Request, { params }: { params: Promise<{ recordId: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const p = await params;
    return ok(accreditationHistorySchema.parse(await removeAccreditation(ctx, p.recordId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/history/[recordId]/remove");
  }
}
