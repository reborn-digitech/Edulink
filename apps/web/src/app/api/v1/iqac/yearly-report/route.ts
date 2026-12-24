import { aqarQuerySchema, aqarSaveSchema, aqarViewSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveYearlyReport, yearlyReport } from "@/lib/aqar-part-a";
import { apiInvalid, budget, HEAVY_READ_BUDGET, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/yearly-report?year= — the yearly report to NAAC as it stands: what the college typed for the year, and every question of the form with the records' figure. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    const refused = await budget(`heavy:${ctx.user.id}`, HEAVY_READ_BUDGET.limit, HEAVY_READ_BUDGET.windowMs);
    if (refused) return refused;
    const parsed = aqarQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(aqarViewSchema.parse(await yearlyReport(ctx, parsed.data.year)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/yearly-report");
  }
}

/** POST /api/v1/iqac/yearly-report — keep parts of the year's report and answers to its questions. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const refused = await budget(`heavy:${ctx.user.id}`, HEAVY_READ_BUDGET.limit, HEAVY_READ_BUDGET.windowMs);
    if (refused) return refused;
    const parsed = aqarSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(aqarViewSchema.parse(await saveYearlyReport(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/yearly-report");
  }
}
