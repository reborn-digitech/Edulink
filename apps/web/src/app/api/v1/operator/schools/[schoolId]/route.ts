import { okSchema, operatorSchoolDetailQuerySchema, operatorSchoolDetailSchema, operatorSchoolUpdateBodySchema } from "@edulink/contracts";
import { AccessError, requireApiOperator } from "@/lib/tenancy";
import { apiFailure, apiInvalid, ok, readJson } from "@/lib/api-v1";
import { updateSchool } from "@/lib/superuser";
import { operatorRefused, operatorSchoolDetail } from "@/lib/api-reads/operator-school";

type Params = { params: Promise<{ schoolId: string }> };

/**
 * GET /api/v1/operator/schools/{schoolId} — one school: its details, its admin invitations, and who has opened it; with
 * ?keptBack=1, at a checked school, the pupils whose record holds a PEN that is not on their account (decision 0013), read
 * through the operator's recorded visit.
 */
export async function GET(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiOperator();
    const { schoolId } = await params;
    const query = operatorSchoolDetailQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return apiInvalid(query);
    const detail = await operatorSchoolDetail(ctx, schoolId, { keptBack: query.data.keptBack === "1" });
    if (!detail) throw new AccessError("root.noSuchSchool", "NOT_FOUND");
    return ok(operatorSchoolDetailSchema.parse(detail));
  } catch (error) {
    return apiFailure(error, "api/v1/operator/schools/[schoolId]");
  }
}

/** PATCH /api/v1/operator/schools/{schoolId} — correct a school's details; only the fields sent change. Audited as superuser.school.update. */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiOperator();
    const { schoolId } = await params;
    const parsed = operatorSchoolUpdateBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const result = await updateSchool(ctx, schoolId, parsed.data);
    if (!result.ok) return operatorRefused(result);
    return ok(okSchema.parse({ ok: true }));
  } catch (error) {
    return apiFailure(error, "api/v1/operator/schools/[schoolId]");
  }
}
