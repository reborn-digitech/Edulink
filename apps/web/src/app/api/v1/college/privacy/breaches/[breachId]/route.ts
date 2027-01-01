import { dataBreachChangeSchema, privacyDeskSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { changeBreach } from "@/lib/data-breaches";
import { privacyDesk } from "@/lib/data-requests";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/college/privacy/breaches/{breachId} — Fill in, close or open again a data breach. */
export async function POST(request: Request, { params }: { params: Promise<{ breachId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const { breachId } = await params;
    const parsed = dataBreachChangeSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await changeBreach(ctx, breachId, parsed.data);
    return ok(privacyDeskSchema.parse(await privacyDesk(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/privacy/breaches/[breachId]");
  }
}
