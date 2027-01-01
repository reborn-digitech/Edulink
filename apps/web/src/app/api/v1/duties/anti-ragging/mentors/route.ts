import { COMMITTEE_STAFF_ROLES, fresherMentorSaveSchema, fresherMentorsQuerySchema, fresherMentorsSchema, streamRecordsCountSchema } from "@edulink/contracts";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { fresherMentors, saveFresherMentors } from "@/lib/fresher-mentors";

const WHERE = "api/v1/duties/anti-ragging/mentors";

/** GET /api/v1/duties/anti-ragging/mentors — The seniors given to the year's freshers, and who has none yet. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles(...COMMITTEE_STAFF_ROLES);
    const query = fresherMentorsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return apiInvalid(query);
    return ok(fresherMentorsSchema.parse(await fresherMentors(ctx, query.data)));
  } catch (error) {
    return moduleFailure(error, WHERE);
  }
}

/** POST /api/v1/duties/anti-ragging/mentors — Freshers given a senior, given another, or left without one. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles(...COMMITTEE_STAFF_ROLES);
    const parsed = fresherMentorSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(streamRecordsCountSchema.parse({ count: (await saveFresherMentors(ctx, parsed.data)).changed }));
  } catch (error) {
    return moduleFailure(error, WHERE);
  }
}
