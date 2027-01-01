import { dataRequestAnswerSchema, privacyDeskSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { answerRequest, privacyDesk } from "@/lib/data-requests";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/college/privacy/requests/{requestId}/answer — Answer or refuse a request, once. */
export async function POST(request: Request, { params }: { params: Promise<{ requestId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const { requestId } = await params;
    const parsed = dataRequestAnswerSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await answerRequest(ctx, requestId, parsed.data);
    return ok(privacyDeskSchema.parse(await privacyDesk(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/privacy/requests/[requestId]/answer");
  }
}
