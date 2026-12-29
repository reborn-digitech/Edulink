import { collegeNumbersSchema, studentNumbersSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { saveStudentNumbers } from "@/lib/student-numbers";

/** POST /api/v1/admin/records/numbers/[membershipId]: one student's national numbers and second programme. */
export async function POST(request: Request, { params }: { params: Promise<{ membershipId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const { membershipId } = await params;
    const parsed = studentNumbersSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(collegeNumbersSchema.parse(await saveStudentNumbers(ctx, membershipId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/admin/records/numbers/[membershipId]");
  }
}
