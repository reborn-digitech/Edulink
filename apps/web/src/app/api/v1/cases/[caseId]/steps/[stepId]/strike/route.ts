import { caseStepStrikeSchema, caseWrittenSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { strikeOut } from "@/lib/cases/work";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** POST /api/v1/cases/{caseId}/steps/{stepId}/strike — A wrong step struck out with its reason; it stays to be read. */
export async function POST(request: Request, { params }: { params: Promise<{ caseId: string; stepId: string }> }) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const p = await params;
    const parsed = caseStepStrikeSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(caseWrittenSchema.parse(await strikeOut(ctx, p.caseId, p.stepId, parsed.data.reason)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/[caseId]/steps/[stepId]/strike");
  }
}
