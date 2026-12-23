import { internshipListQuerySchema, internshipListSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { listInternships } from "@/lib/placement-internships";
import { moduleFailure } from "@/lib/rule-refusal";
import { apiInvalid, ok } from "@/lib/api-v1";

/** GET /api/v1/placement/internships?page= — Internships, what waits for a decision first, 500 to a page, each with the rule its student's programme follows (TA-469, TA-495). */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("TPO", "HOD", "FACULTY", "ADMIN", "PRINCIPAL");
    const parsed = internshipListQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(internshipListSchema.parse(await listInternships(ctx, parsed.data.page)));
  } catch (error) {
    return moduleFailure(error, "api/v1/placement/internships");
  }
}
