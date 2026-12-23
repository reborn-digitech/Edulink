import { caseFindingSaveSchema, caseWrittenSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { enterFinding } from "@/lib/cases/work";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** POST /api/v1/cases/{caseId}/finding — The committee's finding. */
export async function POST(request: Request, { params }: { params: Promise<{ caseId: string }> }) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const p = await params;
    const parsed = caseFindingSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(caseWrittenSchema.parse(await enterFinding(ctx, p.caseId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/[caseId]/finding");
  }
}
