import { academicsChangedResultSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { removeSingleClass } from "@/lib/academics-attendance";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ lectureId: string }> };

/** POST /api/v1/academics/lectures/{lectureId}/remove — Take a moot court or a day of practical training, added by mistake, off the register. */
export async function POST(_request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD");
    const p = await params;
    return ok(academicsChangedResultSchema.parse(await removeSingleClass(ctx, p.lectureId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/lectures/[lectureId]/remove");
  }
}
