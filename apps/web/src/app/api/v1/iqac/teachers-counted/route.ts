import { teachersCountedQuerySchema, teachersCountedSaveSchema, teachersCountedSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveTeachersCounted, teachersCounted } from "@/lib/teachers-counted";
import { apiInvalid, budget, HEAVY_READ_BUDGET, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/teachers-counted?year= — the full-time teachers of an academic year, those who served part of it first with their dates, and whom the college took off. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    const parsed = teachersCountedQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(teachersCountedSchema.parse(await teachersCounted(ctx, parsed.data.year)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/teachers-counted");
  }
}

/** POST /api/v1/iqac/teachers-counted — take teachers off a year's count, each with a reason, or count them again; the open cycle is worked out again. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const refused = await budget(`heavy:${ctx.user.id}`, HEAVY_READ_BUDGET.limit, HEAVY_READ_BUDGET.windowMs);
    if (refused) return refused;
    const parsed = teachersCountedSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(teachersCountedSchema.parse(await saveTeachersCounted(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/teachers-counted");
  }
}
