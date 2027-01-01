import { eResourceUsersQuerySchema, eResourceUsersSaveSchema, eResourceUsersSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { addEResourceUsers, eResourceUsers } from "@/lib/library-eresource-users";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ resourceId: string }> };

/** GET /api/v1/library/eresources/{resourceId}/users?page= — Whom the library asked the provider to give access to; the library's desk alone. */
export async function GET(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("LIBRARIAN", "ADMIN");
    const parsed = eResourceUsersQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(eResourceUsersSchema.parse(await eResourceUsers(ctx, (await params).resourceId, parsed.data.page)));
  } catch (error) {
    return moduleFailure(error, "api/v1/library/eresources/[resourceId]/users");
  }
}

/** POST /api/v1/library/eresources/{resourceId}/users — Add people by student code, library card or e-mail address. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("LIBRARIAN", "ADMIN");
    const parsed = eResourceUsersSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(eResourceUsersSchema.parse(await addEResourceUsers(ctx, (await params).resourceId, parsed.data.codes)));
  } catch (error) {
    return moduleFailure(error, "api/v1/library/eresources/[resourceId]/users");
  }
}
