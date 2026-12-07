import { operatorSchoolRestoreAnswerSchema } from "@edulink/contracts";
import { requireApiOperator } from "@/lib/tenancy";
import { apiFailure, ok } from "@/lib/api-v1";
import { restoreSchool } from "@/lib/superuser";
import { operatorRefused } from "@/lib/api-reads/operator-school";

/**
 * POST /api/v1/operator/schools/{schoolId}/restore — put a removed school back: exactly what removal ended comes back,
 * and a plan price of the school's own that no longer stands against our price is taken off, the answer naming the plans
 * (planPricesReset, left out where none was). A pupil who is on another school's roll now stays recorded as left, and
 * the answer says how many (pupilsOnOtherRolls, left out where none; atCollege at a college). Audited as
 * superuser.school.restore, and a price taken off as superuser.school.planPrice.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ schoolId: string }> }) {
  try {
    const ctx = await requireApiOperator();
    const { schoolId } = await params;
    const result = await restoreSchool(ctx, schoolId);
    if (!result.ok) return operatorRefused(result);
    return ok(
      operatorSchoolRestoreAnswerSchema.parse({
        ok: true,
        ...(result.planPricesReset ? { planPricesReset: result.planPricesReset } : {}),
        ...(result.pupilsOnOtherRolls ? { pupilsOnOtherRolls: result.pupilsOnOtherRolls, ...(result.atCollege ? { atCollege: true } : {}) } : {}),
      }),
    );
  } catch (error) {
    return apiFailure(error, "api/v1/operator/schools/[schoolId]/restore");
  }
}
