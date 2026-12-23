import { purchaseHeadsSaveSchema, purchaseRecordSchema } from "@edulink/contracts";
import { requireApiRole } from "@/lib/tenancy";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { setPurchaseHeads } from "@/lib/inventory";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ purchaseId: string }> };

/** POST /api/v1/admin/inventory/purchases/{purchaseId}/heads — the head of spending of each line of a recorded bill. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRole("ADMIN", "ACCOUNTS");
    const { purchaseId } = await params;
    const parsed = purchaseHeadsSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(purchaseRecordSchema.parse(await setPurchaseHeads(ctx, purchaseId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/admin/inventory/purchases/[purchaseId]/heads");
  }
}
