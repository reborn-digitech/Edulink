import { schoolPlansOpenAnswerSchema, schoolPlansOpenBodySchema, schoolPlansOpenSchema } from "@edulink/contracts";
import { requireApiOperator } from "@/lib/tenancy";
import { apiFailure, apiInvalid, ok, readJson } from "@/lib/api-v1";
import { readSchoolPlansOpen, setSchoolPlansOpen } from "@/lib/school-terms";
import { operatorRefused } from "@/lib/api-reads/operator-school";
import { termsFmt } from "@/lib/terms-fmt";
import { plansOpenSentence } from "@/lib/terms-sentences";

type Params = { params: Promise<{ schoolId: string }> };

/** GET /api/v1/operator/schools/{schoolId}/plans-open — who may enroll at the school and its price for each plan, with what a person pays there. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const ctx = await requireApiOperator();
    const { schoolId } = await params;
    const result = await readSchoolPlansOpen(ctx, schoolId);
    if ("ok" in result) return operatorRefused(result);
    return ok(schoolPlansOpenSchema.parse(result));
  } catch (error) {
    return apiFailure(error, "api/v1/operator/schools/[schoolId]/plans-open");
  }
}

/**
 * PUT /api/v1/operator/schools/{schoolId}/plans-open — the two enrolment switches and each plan's setting, against what the
 * form read; `preview` writes nothing and answers, as `sentence`, what the save would leave, in plain words.
 */
export async function PUT(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiOperator();
    const { schoolId } = await params;
    const parsed = schoolPlansOpenBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const result = await setSchoolPlansOpen(ctx, schoolId, parsed.data);
    if ("ok" in result) return operatorRefused(result);
    const sentence = result.preview && result.changed ? plansOpenSentence(await termsFmt(), result.plansOpen) : null;
    return ok(schoolPlansOpenAnswerSchema.parse({ ...result, sentence }));
  } catch (error) {
    return apiFailure(error, "api/v1/operator/schools/[schoolId]/plans-open");
  }
}
