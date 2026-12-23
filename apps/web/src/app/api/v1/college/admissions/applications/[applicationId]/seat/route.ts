import { collegeApplicationSchema, collegeApplicationSeatBodySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { setApplicationSeat } from "@/lib/college-admissions";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ applicationId: string }> };

/** POST /api/v1/college/admissions/applications/{applicationId}/seat — Fill in or correct the applicant's category and the seat on an application not yet admitted. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const { applicationId } = await params;
    const parsed = collegeApplicationSeatBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(collegeApplicationSchema.parse(await setApplicationSeat(ctx, applicationId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/admissions/applications/[applicationId]/seat");
  }
}
