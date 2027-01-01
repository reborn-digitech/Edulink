import { weekCopiedSchema, weekCopySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { copyWeek } from "@/lib/academics-week";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/academics/timetable/copy — One term's week into another, course by course; what did not fit is answered hour by hour. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = weekCopySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(weekCopiedSchema.parse(await copyWeek(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/timetable/copy");
  }
}
