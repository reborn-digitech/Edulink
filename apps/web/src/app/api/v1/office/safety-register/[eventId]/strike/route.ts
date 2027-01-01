import { safetyEventSchema, safetyEventStrikeSchema } from "@edulink/contracts";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { strikeSafetyEvent } from "@/lib/safety-register";

/** POST /api/v1/office/safety-register/{eventId}/strike — A wrong entry taken back with its reason. */
export async function POST(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "WARDEN");
    const parsed = safetyEventStrikeSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(safetyEventSchema.parse(await strikeSafetyEvent(ctx, (await params).eventId, parsed.data.reason)));
  } catch (error) {
    return moduleFailure(error, "api/v1/office/safety-register/[eventId]/strike");
  }
}
