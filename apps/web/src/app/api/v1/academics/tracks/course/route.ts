import { trackCourseSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { setTrackCourse } from "@/lib/academics-tracks";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/academics/tracks/course — the track one registered course is taken for, or none. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = trackCourseSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(await setTrackCourse(ctx, parsed.data));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/tracks/course");
  }
}
