import { academicEntryRemoveSchema, academicsChangedResultSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { removeUnused } from "@/lib/academics-remove";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/academics/entries/remove — Take off a programme, scheme, course, term, room, division or offering that nothing uses. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "HOD");
    const parsed = academicEntryRemoveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(academicsChangedResultSchema.parse(await removeUnused(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/entries/remove");
  }
}
