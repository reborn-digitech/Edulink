import { annualReportCloseSchema, annualReportSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { annualReport, closeAnnualReport } from "@/lib/annual-report";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/annual-report/close — Close the report, so that nobody writes in it, or open it again. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = annualReportCloseSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await closeAnnualReport(ctx, parsed.data.year, parsed.data.closed);
    return ok(annualReportSchema.parse(await annualReport(ctx, { year: parsed.data.year })));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/annual-report/close");
  }
}
