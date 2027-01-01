import { aicteSheetSchema, aicteTypedSaveSchema } from "@edulink/contracts";
import { aicteSheet } from "@/lib/aicte-sheet";
import { saveAicteTyped } from "@/lib/aicte-typed";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/approvals/aicte/typed — One part of what the college types for a session's sheet: books, a charge, a penalty, its national rank or past admissions. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "IQAC");
    const parsed = aicteTypedSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await saveAicteTyped(ctx, parsed.data);
    return ok(aicteSheetSchema.parse(await aicteSheet(ctx, { session: parsed.data.session })));
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals/aicte/typed");
  }
}
