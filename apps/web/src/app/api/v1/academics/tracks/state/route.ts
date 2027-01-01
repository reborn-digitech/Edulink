import { trackStateSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { setTrackState } from "@/lib/academics-tracks";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/academics/tracks/state — a track finished, left, or taken up again. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = trackStateSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(await setTrackState(ctx, parsed.data));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/tracks/state");
  }
}
