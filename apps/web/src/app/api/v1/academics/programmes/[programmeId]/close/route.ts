import { academicsChangedResultSchema, programmeCloseSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { closeProgramme } from "@/lib/academics-remove";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ programmeId: string }> };

/** POST /api/v1/academics/programmes/{programmeId}/close — Close a programme nobody studies in, or open it again. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const p = await params;
    const parsed = programmeCloseSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(academicsChangedResultSchema.parse(await closeProgramme(ctx, p.programmeId, parsed.data.closed)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/programmes/[programmeId]/close");
  }
}
