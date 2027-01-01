import { academicsChangedResultSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { restoreLecture } from "@/lib/lecture-changes";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ lectureId: string }> };

/** POST /api/v1/academics/lectures/{lectureId}/restore — Put back a class recorded as not held; its marks count again. */
export async function POST(_request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD");
    const p = await params;
    return ok(academicsChangedResultSchema.parse(await restoreLecture(ctx, p.lectureId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/lectures/[lectureId]/restore");
  }
}
