import { dataRequestDaySchema, privacyDeskSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { privacyDesk, setDueDay } from "@/lib/data-requests";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/college/privacy/requests/{requestId}/day — Set the day a request is to be answered by. */
export async function POST(request: Request, { params }: { params: Promise<{ requestId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const { requestId } = await params;
    const parsed = dataRequestDaySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await setDueDay(ctx, requestId, parsed.data);
    return ok(privacyDeskSchema.parse(await privacyDesk(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/privacy/requests/[requestId]/day");
  }
}
