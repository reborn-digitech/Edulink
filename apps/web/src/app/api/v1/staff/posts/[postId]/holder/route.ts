import { postHolderSchema, staffPostOneSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { changeHolder } from "@/lib/staff-posts";

type Params = { params: Promise<{ postId: string }> };

/** POST /api/v1/staff/posts/{postId}/holder — Somebody takes the post, leaves it, or the last of these is put right. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = postHolderSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(staffPostOneSchema.parse(await changeHolder(ctx, (await params).postId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/staff/posts/[postId]/holder");
  }
}
