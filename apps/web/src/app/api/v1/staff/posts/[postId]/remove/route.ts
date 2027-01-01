import { postRemoveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { removePost } from "@/lib/staff-posts";

type Params = { params: Promise<{ postId: string }> };

/** POST /api/v1/staff/posts/{postId}/remove — An entry made by mistake comes off the register. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = postRemoveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await removePost(ctx, (await params).postId, parsed.data.version);
    return ok({ ok: true });
  } catch (error) {
    return moduleFailure(error, "api/v1/staff/posts/[postId]/remove");
  }
}
