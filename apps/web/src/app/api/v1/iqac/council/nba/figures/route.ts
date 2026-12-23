import { councilViewSchema, nbaFiguresSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, budget, HEAVY_READ_BUDGET, ok, readJson } from "@/lib/api-v1";
import { saveNbaFigures } from "@/lib/nba-report";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/council/nba/figures — figures the college types for an engineering report: totals only of a year of which no records are kept here. Audited. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "HOD");
    const parsed = nbaFiguresSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    // The answer is the whole report worked out again: counted as reading it is.
    const refused = await budget(`heavy:${ctx.user.id}`, HEAVY_READ_BUDGET.limit, HEAVY_READ_BUDGET.windowMs);
    if (refused) return refused;
    return ok(councilViewSchema.parse(await saveNbaFigures(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/council/nba/figures");
  }
}
