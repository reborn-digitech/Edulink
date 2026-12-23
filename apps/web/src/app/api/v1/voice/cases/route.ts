import { partyCasesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { PARTY_ROLES, partyCases } from "@/lib/cases/party";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/voice/cases — My own cases, as whoever complained or as whoever is complained of, and the form of a new complaint. */
export async function GET() {
  try {
    const ctx = await requireApiRoles(...PARTY_ROLES);
    return ok(partyCasesSchema.parse(await partyCases(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/voice/cases");
  }
}
