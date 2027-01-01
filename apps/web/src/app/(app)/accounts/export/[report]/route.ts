import { SCHOLARSHIP_SCHEMES, type ScholarshipScheme } from "@edulink/contracts";
import { getT } from "@/lib/i18n/server";
import { exportResponse } from "@/lib/export-file";
import { AccessError, requireApiUser } from "@/lib/tenancy";
import { accountsReport } from "@/lib/accounts";
import { reconciliationSheet } from "@/lib/scholarships";
import { yearHeadsSheet } from "@/lib/year-accounts";
import { feeProposalPdf } from "@/lib/fee-proposal-pdf";
import { RuleRefusal } from "@/lib/rule-refusal";
import { budget, EXPORT_BUDGET } from "@/lib/api-v1";

const REPORTS = ["collection", "defaulters", "receivable", "income-expense", "finance-table", "deposits"] as const;

/**
 * The accounts desk's sheets as files (4 Oct 2026): the auditor's schedules,
 * a scholarship scheme's reconciliation for a year (`reconciliation?scheme=&year=`),
 * the yearly accounts by head, every typed year side by side (`year-heads`), and a
 * session's fee proposal as a PDF (`fee-proposal?year=`).
 * Who may read each is the library's to decide (accounts.ts, scholarships.ts).
 */
export async function GET(request: Request, { params }: { params: Promise<{ report: string }> }) {
  const t = await getT();
  try {
    const ctx = await requireApiUser();
    const refused = await budget(`export:${ctx.user.id}`, EXPORT_BUDGET.limit, EXPORT_BUDGET.windowMs);
    if (refused) return refused;
    const { report } = await params;
    if (report === "reconciliation") {
      const url = new URL(request.url);
      const scheme = url.searchParams.get("scheme") ?? "";
      const year = url.searchParams.get("year") ?? "";
      if (!(SCHOLARSHIP_SCHEMES as readonly string[]).includes(scheme) || !/^\d{4}-\d{2}$/.test(year)) return new Response(t("common.checkTheForm"), { status: 422 });
      return exportResponse(request, await reconciliationSheet(ctx, scheme as ScholarshipScheme, year, t));
    }
    if (report === "fee-proposal") {
      const year = Number(new URL(request.url).searchParams.get("year"));
      if (!Number.isInteger(year) || year < 2000 || year > 2100) return new Response(t("common.checkTheForm"), { status: 422 });
      const { filename, bytes } = await feeProposalPdf(ctx, year);
      return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${filename}"`, "cache-control": "private, no-store" } });
    }
    if (report === "year-heads") return exportResponse(request, await yearHeadsSheet(ctx, t));
    if (!(REPORTS as readonly string[]).includes(report)) return new Response(t("common.checkTheForm"), { status: 404 });
    return exportResponse(request, await accountsReport(ctx, report as (typeof REPORTS)[number], t));
  } catch (error) {
    if (error instanceof AccessError) {
      const status = error.code === "UNAUTHENTICATED" ? 401 : error.code === "NOT_FOUND" ? 404 : 403;
      return new Response(t(error.key, error.vars), { status });
    }
    if (error instanceof RuleRefusal) return new Response(t(error.key, error.vars), { status: error.status });
    console.error("[accounts export]", error);
    return new Response(t("common.somethingWrong"), { status: 500 });
  }
}
