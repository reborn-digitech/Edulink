import { studentLinesResultSchema, universityListSchema, universityQuerySchema, universityStepSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { stepUniversity, universityList } from "@/lib/university-registration";

/** GET /api/v1/admin/records/university: where each student's registration with the university stands. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = universityQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(universityListSchema.parse(await universityList(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/admin/records/university");
  }
}

/** POST /api/v1/admin/records/university: one step for the students named. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = universityStepSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(studentLinesResultSchema.parse(await stepUniversity(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/admin/records/university");
  }
}
