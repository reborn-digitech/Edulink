import { researcherIdsSavedSchema, researcherIdsSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveResearcherIds } from "@/lib/researcher-ids";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/researcher-ids — A teacher's ORCID, Scopus and other public numbers: their own, or the office's for them. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "FACULTY", "HOD");
    const parsed = researcherIdsSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(researcherIdsSavedSchema.parse(await saveResearcherIds(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/researcher-ids");
  }
}
