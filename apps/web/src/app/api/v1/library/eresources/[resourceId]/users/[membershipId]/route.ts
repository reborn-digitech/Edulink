import { eResourceUsersSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { removeEResourceUser } from "@/lib/library-eresource-users";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ resourceId: string; membershipId: string }> };

/** DELETE /api/v1/library/eresources/{resourceId}/users/{membershipId} — One person off the list, once the provider has closed the access. */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("LIBRARIAN", "ADMIN");
    const p = await params;
    return ok(eResourceUsersSchema.parse(await removeEResourceUser(ctx, p.resourceId, p.membershipId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/library/eresources/[resourceId]/users/[membershipId]");
  }
}
