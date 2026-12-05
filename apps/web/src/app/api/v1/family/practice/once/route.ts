import { familyChildQuerySchema, practiceOnceListSchema } from "@edulink/contracts";
import { parentPracticeOnce, requireApiParent } from "@/lib/api-reads/family";
import { apiFailure, apiInvalid, ok } from "@/lib/api-v1";
import { query } from "../../_shared";

/**
 * GET /api/v1/family/practice/once?childId= — the sets a teacher assigned to a child's classes and how each went, read-only
 * (decision 0008; decision 0012, decision 8): what the web's practice page shows a guardian, beside the plan card or alone.
 */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiParent();
    const parsed = familyChildQuerySchema.safeParse(query(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(practiceOnceListSchema.parse(await parentPracticeOnce(ctx, parsed.data.childId)));
  } catch (error) {
    return apiFailure(error, "api/v1/family/practice/once");
  }
}
