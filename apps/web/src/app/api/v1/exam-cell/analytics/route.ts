import { examAnalyticsQuerySchema, examAnalyticsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ANALYSIS_READERS } from "@/lib/exam-analysis-access";
import { examAnalytics } from "@/lib/exam-cell-marks";
import { resultGroups } from "@/lib/exam-result-groups";
import { apiInvalid, ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/exam-cell/analytics — Pass rates by course, faculty and division, the trend, the first-year figures; students by programme, gender and category, the grades, and a programme's rank list. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles(...ANALYSIS_READERS);
    const parsed = examAnalyticsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const { termId, ...q } = parsed.data;
    const a = await examAnalytics(ctx, termId);
    return ok(examAnalyticsSchema.parse({ ...a, ...(await resultGroups(ctx, { ...q, termId: a.termId })) }));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/analytics");
  }
}
