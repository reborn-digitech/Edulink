import { accreditationHistorySchema, accreditationSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { changeAccreditation } from "@/lib/accreditation-history";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/history/{recordId} — Correct an entry, sent whole. */
export async function POST(request: Request, { params }: { params: Promise<{ recordId: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const p = await params;
    const parsed = accreditationSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(accreditationHistorySchema.parse(await changeAccreditation(ctx, p.recordId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/history/[recordId]");
  }
}
