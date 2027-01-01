import { academicsCountResultSchema, creditHeadsSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveCourseHeads } from "@/lib/academics-credits";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/academics/courses/heads — the credit head of many courses of a scheme at once, and the least credits it asks under each head. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = creditHeadsSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(academicsCountResultSchema.parse(await saveCourseHeads(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/courses/heads");
  }
}
