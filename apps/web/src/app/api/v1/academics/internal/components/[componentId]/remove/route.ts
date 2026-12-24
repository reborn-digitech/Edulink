import { academicsChangedResultSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { removeComponent } from "@/lib/academics-assessment";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ componentId: string }> };

/** POST /api/v1/academics/internal/components/{componentId}/remove — Take off an internal test nobody has a mark in. */
export async function POST(_request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD");
    const p = await params;
    return ok(academicsChangedResultSchema.parse(await removeComponent(ctx, p.componentId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/internal/components/[componentId]/remove");
  }
}
