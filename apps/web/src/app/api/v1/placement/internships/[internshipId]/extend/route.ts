import { internshipExtendSchema, internshipViewSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { extendInternship } from "@/lib/placement-internships";
import { moduleFailure } from "@/lib/rule-refusal";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";

type Params = { params: Promise<{ internshipId: string }> };

/** POST /api/v1/placement/internships/{internshipId}/extend — A later last day. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("TPO", "HOD");
    const p = await params;
    const parsed = internshipExtendSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(internshipViewSchema.parse(await extendInternship(ctx, p.internshipId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/placement/internships/[internshipId]/extend");
  }
}
