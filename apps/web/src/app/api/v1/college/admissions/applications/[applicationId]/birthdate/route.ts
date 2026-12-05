import { collegeApplicationBirthdateBodySchema, collegeApplicationSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { setApplicationBirthdate } from "@/lib/college-admissions";
import { apiFailure, apiInvalid, ok, readJson } from "@/lib/api-v1";

type Params = { params: Promise<{ applicationId: string }> };

/** POST /api/v1/college/admissions/applications/{applicationId}/birthdate — Set or correct the applicant's date of birth on an application not yet admitted; admission needs it. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const { applicationId } = await params;
    const parsed = collegeApplicationBirthdateBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(collegeApplicationSchema.parse(await setApplicationBirthdate(ctx, applicationId, parsed.data.birthdateKey)));
  } catch (error) {
    return apiFailure(error, "api/v1/college/admissions/applications/[applicationId]/birthdate");
  }
}
