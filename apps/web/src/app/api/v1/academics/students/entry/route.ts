import { seatEntriesSavedSchema, seatEntriesSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveSeatEntries } from "@/lib/academics";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/academics/students/entry — One way of entry for several students who have none on record. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = seatEntriesSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(seatEntriesSavedSchema.parse(await saveSeatEntries(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/students/entry");
  }
}
