import { studentLinesResultSchema, universitySheetSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { pasteUniversity } from "@/lib/university-registration";

/** POST /api/v1/admin/records/university/sheet: the numbers the university gave a class, pasted and shown first with `preview`. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = universitySheetSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(studentLinesResultSchema.parse(await pasteUniversity(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/admin/records/university/sheet");
  }
}
