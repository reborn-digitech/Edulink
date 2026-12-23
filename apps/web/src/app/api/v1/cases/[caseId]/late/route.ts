import { caseLateSchema, caseWrittenSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { writeLateReason } from "@/lib/cases/work";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** POST /api/v1/cases/{caseId}/late — The internal committee's reasons for a complaint that came after three months. */
export async function POST(request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const p = await params;
    const parsed = caseLateSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(caseWrittenSchema.parse(await writeLateReason(ctx, p.caseId, parsed.data.reason)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/[caseId]/late");
  }
}
