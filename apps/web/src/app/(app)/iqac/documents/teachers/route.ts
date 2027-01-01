import { teacherListQuerySchema } from "@edulink/contracts";
import { getT } from "@/lib/i18n/server";
import { exportResponse } from "@/lib/export-file";
import { AccessError, requireApiUser } from "@/lib/tenancy";
import { RuleRefusal } from "@/lib/rule-refusal";
import { teacherListFile } from "@/lib/teacher-list";
import { budget, EXPORT_BUDGET } from "@/lib/api-v1";

/** The teachers of a year row by row (`?year=2025`), or with `&list=others` the other staff by group, as a CSV file; `&format=xlsx` gives a workbook. */
export async function GET(request: Request) {
  const t = await getT();
  try {
    const ctx = await requireApiUser();
    const refused = await budget(`export:${ctx.user.id}`, EXPORT_BUDGET.limit, EXPORT_BUDGET.windowMs);
    if (refused) return refused;
    const params = new URL(request.url).searchParams;
    const query = teacherListQuerySchema.safeParse({ year: params.get("year") || undefined });
    if (!query.success) return new Response(t("common.checkTheForm"), { status: 422 });
    return await exportResponse(request, await teacherListFile(ctx, query.data.year, params.get("list") === "others" ? "OTHERS" : "TEACHERS"));
  } catch (error) {
    if (error instanceof RuleRefusal) return new Response(t(error.key, error.vars), { status: error.status });
    if (error instanceof AccessError) {
      const status = error.code === "UNAUTHENTICATED" ? 401 : error.code === "NOT_FOUND" ? 404 : 403;
      return new Response(t(error.key, error.vars), { status });
    }
    console.error("[teacher list]", error);
    return new Response(t("common.somethingWrong"), { status: 500 });
  }
}
