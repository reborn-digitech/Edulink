import { ombudspersonSavedSchema, ombudspersonSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveOmbudsperson } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/ombudsperson — To whom a student may appeal: the name, how to reach them, the university and the term. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = ombudspersonSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(ombudspersonSavedSchema.parse(await saveOmbudsperson(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/ombudsperson");
  }
}
