import { examAnalyticsFileQuerySchema, officeCsvExportSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ANALYSIS_READERS } from "@/lib/exam-analysis-access";
import { analysisCsv } from "@/lib/exam-result-groups";
import { apiInvalid, ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/exam-cell/analytics/file — The analysis of a term, or with file=RANKS the rank lists (CSV text). */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles(...ANALYSIS_READERS);
    const parsed = examAnalyticsFileQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const file = await analysisCsv(ctx, parsed.data);
    return ok(officeCsvExportSchema.parse({ filename: file.name, csv: file.csv, rows: Math.max(0, file.csv.split("\n").filter(Boolean).length - 1) }));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/analytics/file");
  }
}
