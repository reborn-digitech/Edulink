import { councilViewSchema, nbaSetUpSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, budget, HEAVY_READ_BUDGET, ok, readJson } from "@/lib/api-v1";
import { saveNbaSetUp } from "@/lib/nba-report";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/council/nba/set-up — the quality coordinator confirms what an engineering report counts and its format; the first save makes the report. Audited. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC");
    const parsed = nbaSetUpSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    // The answer is the whole report worked out again: counted as reading it is.
    const refused = await budget(`heavy:${ctx.user.id}`, HEAVY_READ_BUDGET.limit, HEAVY_READ_BUDGET.windowMs);
    if (refused) return refused;
    return ok(councilViewSchema.parse(await saveNbaSetUp(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/council/nba/set-up");
  }
}
