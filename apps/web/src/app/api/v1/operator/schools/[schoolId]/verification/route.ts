import { operatorSchoolVerificationBodySchema, operatorSchoolVerificationSchema } from "@edulink/contracts";
import { requireApiOperator } from "@/lib/tenancy";
import { apiFailure, apiInvalid, ok, readJson } from "@/lib/api-v1";
import { setSchoolVerified } from "@/lib/superuser";
import { operatorRefused } from "@/lib/api-reads/operator-school";

/**
 * POST /api/v1/operator/schools/{schoolId}/verification — give or withdraw
 * the operator's mark that the school has been checked. The mark lets a
 * school bring over, by PEN and date of birth, a pupil who has an account from
 * another school, and set, change or remove the date of birth, the legal name or the PEN
 * of a person who is or was at another school or college here, or who has a
 * child at one (decision 0013, rule 1). Giving it moves the PENs the school
 * kept on its own records onto its pupils' accounts where they may go, and the
 * answer says how many moved and which records were left out (decision 0013).
 * A removed school is refused; a school already in the state asked for answers
 * 200 and its mark stays as it is. Audited as
 * superuser.school.verify or superuser.school.unverify.
 */
export async function POST(request: Request, { params }: { params: Promise<{ schoolId: string }> }) {
  try {
    const ctx = await requireApiOperator();
    const { schoolId } = await params;
    const parsed = operatorSchoolVerificationBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const result = await setSchoolVerified(ctx, schoolId, parsed.data.verified);
    if (!result.ok) return operatorRefused(result);
    return ok(operatorSchoolVerificationSchema.parse({ ok: true, moved: result.moved, leftOut: result.leftOut, moveFailed: result.moveFailed, atCollege: result.atCollege }));
  } catch (error) {
    return apiFailure(error, "api/v1/operator/schools/[schoolId]/verification");
  }
}
