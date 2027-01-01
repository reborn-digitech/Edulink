import { eResourceUsersExportQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { eResourceUsersFile } from "@/lib/library-eresource-users";
import { apiInvalid, budget, EXPORT_BUDGET } from "@/lib/api-v1";
import { exportResponse } from "@/lib/export-file";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/library/eresources/{resourceId}/users/export?batch=&format= — The people who are here, for the provider: all, or fifty at a time (audited). */
export async function GET(request: Request, { params }: { params: Promise<{ resourceId: string }> }) {
  try {
    const ctx = await requireApiRoles("LIBRARIAN", "ADMIN");
    const parsed = eResourceUsersExportQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const refused = await budget(`export:${ctx.user.id}`, EXPORT_BUDGET.limit, EXPORT_BUDGET.windowMs);
    if (refused) return refused;
    return await exportResponse(request, await eResourceUsersFile(ctx, (await params).resourceId, parsed.data.batch));
  } catch (error) {
    return moduleFailure(error, "api/v1/library/eresources/[resourceId]/users/export");
  }
}
