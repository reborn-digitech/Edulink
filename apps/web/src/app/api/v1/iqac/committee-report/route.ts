import { developmentReportSaveSchema, developmentReportSchema, qualityPlanQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { committeeReport, saveCommitteeReport } from "@/lib/development-committee";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/committee-report — The Development Committee's report of a year to 30 June, with the meetings held in it. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    const parsed = qualityPlanQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(developmentReportSchema.parse(await committeeReport(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/committee-report");
  }
}

/** POST /api/v1/iqac/committee-report — Write the report, or mark it sent. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = developmentReportSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await saveCommitteeReport(ctx, parsed.data);
    return ok(developmentReportSchema.parse(await committeeReport(ctx, { year: parsed.data.year })));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/committee-report");
  }
}
