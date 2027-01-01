import { weekSheetResultSchema, weekSheetSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { weekSheet } from "@/lib/academics-week";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/academics/timetable/sheet — A pasted week read line by line; written only with `save`, and then the lines that fit. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = weekSheetSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(weekSheetResultSchema.parse(await weekSheet(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/timetable/sheet");
  }
}
