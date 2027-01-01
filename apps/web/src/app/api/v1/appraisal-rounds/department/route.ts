import { appraisalDepartmentSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { departmentAppraisals } from "@/lib/appraisal-rounds";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/appraisal-rounds/department — The sheets of the head's own teachers. */
export async function GET() {
  try {
    const ctx = await requireApiRoles("HOD");
    return ok(appraisalDepartmentSchema.parse(await departmentAppraisals(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/appraisal-rounds/department");
  }
}
