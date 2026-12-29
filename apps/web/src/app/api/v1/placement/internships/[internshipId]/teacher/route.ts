import { internshipTeacherSchema, internshipViewSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { changeInternshipTeacher } from "@/lib/placement-internships";
import { moduleFailure } from "@/lib/rule-refusal";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";

type Params = { params: Promise<{ internshipId: string }> };

/** POST /api/v1/placement/internships/{internshipId}/teacher — Another supervising teacher. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("TPO", "HOD");
    const p = await params;
    const parsed = internshipTeacherSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(internshipViewSchema.parse(await changeInternshipTeacher(ctx, p.internshipId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/placement/internships/[internshipId]/teacher");
  }
}
