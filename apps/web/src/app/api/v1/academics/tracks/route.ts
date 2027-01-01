import { trackSaveSchema, tracksQuerySchema, tracksSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { listTracks, saveTrack } from "@/lib/academics-tracks";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/academics/tracks — the students' minors, honours and research years, with what is earned for each. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "HOD", "EXAM_CONTROLLER");
    const parsed = tracksQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(tracksSchema.parse(await listTracks(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/tracks");
  }
}

/** POST /api/v1/academics/tracks — a student put on a minor, honours or the research year, or one put right. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = trackSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(await saveTrack(ctx, parsed.data));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/tracks");
  }
}
