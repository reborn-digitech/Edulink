import { teacherCredentialSaveSchema, teacherCredentialsQuerySchema, teacherCredentialsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveTeacherCredential, teacherCredentials } from "@/lib/teacher-credentials";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/faculty-records/credentials — Council registrations, AICTE numbers and university approvals: a teacher's own, or everybody's for the office and the principal. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD", "ADMIN", "PRINCIPAL");
    const parsed = teacherCredentialsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(teacherCredentialsSchema.parse(await teacherCredentials(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/faculty-records/credentials");
  }
}

/** POST /api/v1/iqac/faculty-records/credentials — The office adds, corrects, renews or closes one, or enters the day of a leaving. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = teacherCredentialSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(teacherCredentialsSchema.parse(await saveTeacherCredential(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/faculty-records/credentials");
  }
}
