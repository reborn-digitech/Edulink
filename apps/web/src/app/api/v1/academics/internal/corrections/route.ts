import { academicsIdResultSchema, internalCorrectionAskSchema, internalCorrectionsQuerySchema, internalCorrectionsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { askInternalCorrection, internalCorrections } from "@/lib/internal-corrections";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/academics/internal/corrections — A course's corrections of closed internal marks (?offeringId=), or those that wait. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD", "EXAM_CONTROLLER", "ADMIN", "PRINCIPAL");
    const parsed = internalCorrectionsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(internalCorrectionsSchema.parse(await internalCorrections(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/internal/corrections");
  }
}

/** POST /api/v1/academics/internal/corrections — Ask for one student's mark in one closed test to be put right. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD");
    const parsed = internalCorrectionAskSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(academicsIdResultSchema.parse(await askInternalCorrection(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/internal/corrections");
  }
}
