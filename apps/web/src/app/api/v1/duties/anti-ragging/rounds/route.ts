import { antiRaggingRoundSaveSchema, antiRaggingRoundSchema, antiRaggingRoundsSchema, COMMITTEE_STAFF_ROLES } from "@edulink/contracts";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { antiRaggingRounds, saveAntiRaggingRound } from "@/lib/anti-ragging";

const WHERE = "api/v1/duties/anti-ragging/rounds";

/** GET /api/v1/duties/anti-ragging/rounds — The squad's rounds of every place, for the squad, the office, the head and a sitting member of the anti-ragging committee. */
export async function GET() {
  try {
    return ok(antiRaggingRoundsSchema.parse(await antiRaggingRounds(await requireApiRoles(...COMMITTEE_STAFF_ROLES))));
  } catch (error) {
    return moduleFailure(error, WHERE);
  }
}

/** POST /api/v1/duties/anti-ragging/rounds — A round logged, or corrected by its `id`, by a member of the squad or the office. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "FACULTY", "HOD");
    const parsed = antiRaggingRoundSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(antiRaggingRoundSchema.parse(await saveAntiRaggingRound(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, WHERE);
  }
}
