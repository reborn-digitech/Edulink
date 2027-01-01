import { teacherListQuerySchema, teacherListSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { teacherList } from "@/lib/teacher-list";
import { apiInvalid, ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/teacher-list?year= — The teachers of a year row by row, and the other staff by group, sex and category, for the office and the principal. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = teacherListQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(teacherListSchema.parse(await teacherList(ctx, parsed.data.year)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/teacher-list");
  }
}
