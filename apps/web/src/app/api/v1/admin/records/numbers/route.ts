import { studentLinesResultSchema, studentNumbersListSchema, studentNumbersQuerySchema, studentNumbersSheetSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { numbersList, pasteStudentNumbers } from "@/lib/student-numbers";

/** GET /api/v1/admin/records/numbers: who has no APAAR or credit bank number. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = studentNumbersQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(studentNumbersListSchema.parse(await numbersList(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/admin/records/numbers");
  }
}

/** POST /api/v1/admin/records/numbers: the numbers of a class pasted, shown first with `preview`. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = studentNumbersSheetSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(studentLinesResultSchema.parse(await pasteStudentNumbers(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/admin/records/numbers");
  }
}
