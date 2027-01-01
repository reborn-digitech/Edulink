import { annualReportQuerySchema, annualReportSaveSchema, annualReportSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { annualReport, saveAnnualReport } from "@/lib/annual-report";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/annual-report — The annual report of a year: the departments' parts and the year's figures. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    const parsed = annualReportQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(annualReportSchema.parse(await annualReport(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/annual-report");
  }
}

/** POST /api/v1/iqac/annual-report — The day the parts are asked for, and the foreword. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = annualReportSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await saveAnnualReport(ctx, parsed.data);
    return ok(annualReportSchema.parse(await annualReport(ctx, { year: parsed.data.year })));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/annual-report");
  }
}
