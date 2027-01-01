import { teacherHistoriesSchema, teacherHistoryQuerySchema, teacherHistorySaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveTeacherHistory, teacherHistories } from "@/lib/teacher-history";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/faculty-records/history — Degrees, past posts, ranks, subjects and eligibility tests: a teacher's own, or everybody's for the desk. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD", "ADMIN", "PRINCIPAL", "IQAC");
    const parsed = teacherHistoryQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(teacherHistoriesSchema.parse(await teacherHistories(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/faculty-records/history");
  }
}

/** POST /api/v1/iqac/faculty-records/history — A teacher adds, corrects or takes away their own entry; subjects and tests are the office's to write as well. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD", "ADMIN", "PRINCIPAL");
    const parsed = teacherHistorySaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(teacherHistoriesSchema.parse(await saveTeacherHistory(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/faculty-records/history");
  }
}
