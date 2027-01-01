import { appraisalSheetSchema, appraisalStepSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { oneAppraisalSheet, stepSheet } from "@/lib/appraisal-rounds";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ sheetId: string }> };

/** GET /api/v1/appraisal-rounds/sheets/{sheetId} — One sheet, as its reader may see it. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("PRINCIPAL", "HOD", "FACULTY", "LIBRARIAN");
    return ok(appraisalSheetSchema.parse(await oneAppraisalSheet(ctx, (await params).sheetId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/appraisal-rounds/sheets/[sheetId]");
  }
}

/** POST /api/v1/appraisal-rounds/sheets/{sheetId} — The head's step, or the principal's. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("PRINCIPAL", "HOD");
    const parsed = appraisalStepSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(appraisalSheetSchema.parse(await stepSheet(ctx, (await params).sheetId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/appraisal-rounds/sheets/[sheetId]");
  }
}
