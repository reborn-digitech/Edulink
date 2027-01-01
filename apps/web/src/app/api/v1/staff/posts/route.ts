import { postSaveSchema, postsQuerySchema, staffPostOneSchema, staffPostsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { savePost, staffPosts } from "@/lib/staff-posts";

/** GET /api/v1/staff/posts — The register of sanctioned posts, with its figures on a day. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "IQAC");
    const parsed = postsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(staffPostsSchema.parse(await staffPosts(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/staff/posts");
  }
}

/** POST /api/v1/staff/posts — Enter a post, or put its facts right with its id. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = postSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(staffPostOneSchema.parse((await savePost(ctx, parsed.data)).post));
  } catch (error) {
    return moduleFailure(error, "api/v1/staff/posts");
  }
}
