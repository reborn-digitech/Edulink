import { iqacEvidenceQuerySchema, iqacEvidenceUploadSchema, iqacFilesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { listEvidence, uploadEvidence } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/evidence — The documents the IQAC cites, newest first, 200 to a page. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    const parsed = iqacEvidenceQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(iqacFilesSchema.parse(await listEvidence(ctx, parsed.data.page)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/evidence");
  }
}

/** POST /api/v1/iqac/evidence — Register an uploaded file (its upload ticket) as evidence. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = iqacEvidenceUploadSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const b = parsed.data;
    return ok(iqacFilesSchema.parse(await uploadEvidence(ctx, b)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/evidence");
  }
}
