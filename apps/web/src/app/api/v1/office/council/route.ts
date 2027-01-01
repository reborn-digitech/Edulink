import { councilRecordSchema, studentCouncilSaveSchema, studentCouncilViewSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { councilRecord, saveCouncil } from "@/lib/council-notices";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/office/council — a college's councils of every year, how each was chosen, and the students on its other committees. */
export async function GET() {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    return ok(councilRecordSchema.parse(await councilRecord(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/office/council");
  }
}

/** POST /api/v1/office/council — the office names the student council and its members by student code (audited). */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = studentCouncilSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(studentCouncilViewSchema.parse(await saveCouncil(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/office/council");
  }
}
