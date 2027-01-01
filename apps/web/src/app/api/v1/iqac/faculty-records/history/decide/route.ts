import { teacherHistoryDecidedSchema, teacherHistoryDecideSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { decideTeacherRow } from "@/lib/teacher-history";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/faculty-records/history/decide — The office or the principal confirms a teacher's entry, or sends it back. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = teacherHistoryDecideSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(teacherHistoryDecidedSchema.parse(await decideTeacherRow(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/faculty-records/history/decide");
  }
}
