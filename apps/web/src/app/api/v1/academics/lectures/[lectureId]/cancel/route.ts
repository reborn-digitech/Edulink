import { academicsChangedResultSchema, lectureCancelSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { cancelLecture } from "@/lib/lecture-changes";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ lectureId: string }> };

/** POST /api/v1/academics/lectures/{lectureId}/cancel — Record that a class was not held, or will not be, with the reason. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD");
    const p = await params;
    const parsed = lectureCancelSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(academicsChangedResultSchema.parse(await cancelLecture(ctx, p.lectureId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/lectures/[lectureId]/cancel");
  }
}
