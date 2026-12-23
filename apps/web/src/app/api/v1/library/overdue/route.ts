import { libraryOverdueQuerySchema, libraryOverdueSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { overdueLoans } from "@/lib/library";
import { apiFailure, apiInvalid, ok } from "@/lib/api-v1";

/** GET /api/v1/library/overdue?page= — The loans past their due day, 500 to a page, with the count of all. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("LIBRARIAN", "ADMIN", "PRINCIPAL");
    const parsed = libraryOverdueQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(libraryOverdueSchema.parse(await overdueLoans(ctx, parsed.data.page)));
  } catch (error) {
    return apiFailure(error, "api/v1/library/overdue");
  }
}
