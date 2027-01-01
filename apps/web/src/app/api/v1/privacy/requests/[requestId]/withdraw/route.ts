import { myDataSchema } from "@edulink/contracts";
import { requireApiSession } from "@/lib/api-reads/shared";
import { ok } from "@/lib/api-v1";
import { myData, withdrawRequest } from "@/lib/data-requests";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/privacy/requests/{requestId}/withdraw — Take back what I asked, while it is open. */
export async function POST(_request: Request, { params }: { params: Promise<{ requestId: string }> }) {
  try {
    const ctx = await requireApiSession();
    await withdrawRequest(ctx, (await params).requestId);
    return ok(myDataSchema.parse(await myData(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/privacy/requests/[requestId]/withdraw");
  }
}
