import { PAYROLL_EXPORT_KINDS, PAYROLL_EXPORT_SLUG, payrollExportFileSchema } from "@edulink/contracts";
import { AccessError, requireApiRole } from "@/lib/tenancy";
import { ok } from "@/lib/api-v1";
import { payrollExport } from "@/lib/payroll";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/admin/payroll/runs/{month}/export/{kind} — pf-ecr, pf-arrears (?arrearsOf=2026-04 for one of its months), esi, bank-advice, upi-advice, pt or tds, cut from a LOCKED run. Audited. */
export async function GET(request: Request, { params }: { params: Promise<{ month: string; kind: string }> }) {
  try {
    const ctx = await requireApiRole("ADMIN", "ACCOUNTS");
    const { month, kind } = await params;
    const code = PAYROLL_EXPORT_KINDS.find((k) => PAYROLL_EXPORT_SLUG[k] === kind);
    if (!code) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    const arrearsOf = new URL(request.url).searchParams.get("arrearsOf") ?? undefined;
    return ok(payrollExportFileSchema.parse(await payrollExport(ctx, month, code, { arrearsOf })));
  } catch (error) {
    return moduleFailure(error, "api/v1/admin/payroll/runs/[month]/export/[kind]");
  }
}
