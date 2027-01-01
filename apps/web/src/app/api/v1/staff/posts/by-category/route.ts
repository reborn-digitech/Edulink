import { postsByCategorySchema, postsDayQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { postsByCategory } from "@/lib/staff-posts";

/** GET /api/v1/staff/posts/by-category — The teaching posts of a day by rank and category, men and women. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = postsDayQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(postsByCategorySchema.parse(await postsByCategory(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/staff/posts/by-category");
  }
}
