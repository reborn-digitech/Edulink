import { committeeReportSaveSchema, committeeReportSchema, committeeReportsQuerySchema, committeeReportsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, budget, ok, PDF_BUDGET, readJson } from "@/lib/api-v1";
import { committeeReports, committeeReportSheet, saveCommitteeReport } from "@/lib/committee-reports";
import { getLocale } from "@/lib/i18n/server";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

const WHERE = "api/v1/committees/reports";

/** GET /api/v1/committees/reports?kind=&from=&as=pdf&language= — The reports recorded as sent, and the counts of one period: numbers, and no person. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const parsed = committeeReportsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const { kind, from, as, language } = parsed.data;
    if (as === "json") return ok(committeeReportsSchema.parse(await committeeReports(ctx, { kind, from })));
    const refused = await budget(`pdf:${ctx.user.id}`, PDF_BUDGET.limit, PDF_BUDGET.windowMs);
    if (refused) return refused;
    const bytes = await committeeReportSheet(ctx, { kind: kind!, from: from! }, language ?? (await getLocale()));
    return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="report-${from}.pdf"`, "cache-control": "private, no-store" } });
  } catch (error) {
    return moduleFailure(error, WHERE);
  }
}

/** POST /api/v1/committees/reports — A report recorded as sent, with its day and to whom, or with `seen` corrected. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const parsed = committeeReportSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(committeeReportSchema.parse(await saveCommitteeReport(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, WHERE);
  }
}
