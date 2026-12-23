import { caseYearQuerySchema, caseYearSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, budget, ok, PDF_BUDGET } from "@/lib/api-v1";
import { caseYear, caseYearSheet } from "@/lib/cases/yearly";
import { getLocale } from "@/lib/i18n/server";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** GET /api/v1/cases/yearly?year=&as=pdf&language= — The year's figures of the committees whose cases the caller reads: numbers, and no person. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const parsed = caseYearQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const { year, as, language } = parsed.data;
    if (as === "json") return ok(caseYearSchema.parse(await caseYear(ctx, year)));
    const refused = await budget(`pdf:${ctx.user.id}`, PDF_BUDGET.limit, PDF_BUDGET.windowMs);
    if (refused) return refused;
    const bytes = await caseYearSheet(ctx, year, language ?? (await getLocale()));
    return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="cases-${year}.pdf"`, "cache-control": "private, no-store" } });
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/yearly");
  }
}
