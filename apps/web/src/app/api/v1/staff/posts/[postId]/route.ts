import { staffPostOneSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { oneStaffPost } from "@/lib/staff-posts";

type Params = { params: Promise<{ postId: string }> };

/** GET /api/v1/staff/posts/{postId} — One post with its earlier holders. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "IQAC");
    return ok(staffPostOneSchema.parse(await oneStaffPost(ctx, (await params).postId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/staff/posts/[postId]");
  }
}
