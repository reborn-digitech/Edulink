import { accreditationHistorySchema, accreditationSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { accreditationHistory, addAccreditation } from "@/lib/accreditation-history";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/history — The accreditations the college has had, the grade in force and what NAAC's notice says. */
export async function GET() {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    return ok(accreditationHistorySchema.parse(await accreditationHistory(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/history");
  }
}

/** POST /api/v1/iqac/history — Enter an accreditation as its certificate prints it. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = accreditationSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(accreditationHistorySchema.parse(await addAccreditation(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/history");
  }
}
