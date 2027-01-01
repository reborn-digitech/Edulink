import { safetyEventSaveSchema, safetyEventSchema, safetyRegisterQuerySchema, safetyRegisterSchema } from "@edulink/contracts";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { safetyRegister, saveSafetyEvent } from "@/lib/safety-register";

const WHERE = "api/v1/office/safety-register";

/** GET /api/v1/office/safety-register — A college's safety register of one academic year, or what is still to do. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "WARDEN");
    const query = safetyRegisterQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return apiInvalid(query);
    return ok(safetyRegisterSchema.parse(await safetyRegister(ctx, query.data)));
  } catch (error) {
    return moduleFailure(error, WHERE);
  }
}

/** POST /api/v1/office/safety-register — An entry written or, with its `id` and `version`, corrected. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "WARDEN");
    const parsed = safetyEventSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(safetyEventSchema.parse(await saveSafetyEvent(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, WHERE);
  }
}
