import { plansOpenBulkAnswerSchema, plansOpenBulkBodySchema } from "@edulink/contracts";
import { requireApiOperator } from "@/lib/tenancy";
import { apiFailure, apiInvalid, ok, readJson } from "@/lib/api-v1";
import { bulkPlansOpen } from "@/lib/school-terms";
import { getT } from "@/lib/i18n/server";

/**
 * POST /api/v1/operator/plans-open/bulk — one enrolment switch over 1 to 100 schools; `preview` writes nothing. A college is
 * skipped for Teachers, as a school not found or removed is, each with why.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiOperator();
    const parsed = plansOpenBulkBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const result = await bulkPlansOpen(ctx, parsed.data);
    const t = await getT();
    return ok(plansOpenBulkAnswerSchema.parse({ preview: result.preview, changed: result.changed, skipped: result.skipped.map((s) => ({ schoolId: s.schoolId, name: s.name, reason: t(s.reasonKey) })) }));
  } catch (error) {
    return apiFailure(error, "api/v1/operator/plans-open/bulk");
  }
}
