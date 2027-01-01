import { dataRequestCorrectSchema, privacyDeskSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { correctRequest, privacyDesk } from "@/lib/data-requests";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/college/privacy/requests/{requestId} — Put right a request the office entered, while it is open. */
export async function POST(request: Request, { params }: { params: Promise<{ requestId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const { requestId } = await params;
    const parsed = dataRequestCorrectSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await correctRequest(ctx, requestId, parsed.data);
    return ok(privacyDeskSchema.parse(await privacyDesk(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/privacy/requests/[requestId]");
  }
}
