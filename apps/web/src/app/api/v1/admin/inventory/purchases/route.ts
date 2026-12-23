import { purchaseRecordSaveSchema, purchaseRecordSchema, purchaseRecordsQuerySchema, purchaseRecordsSchema } from "@edulink/contracts";
import { requireApiRole } from "@/lib/tenancy";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { listPurchases, recordPurchase } from "@/lib/inventory";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/admin/inventory/purchases — the bills, newest first; ?heads=missing those with a line that carries no head of spending. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRole("ADMIN", "PRINCIPAL", "ACCOUNTS");
    const q = purchaseRecordsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!q.success) return apiInvalid(q);
    return ok(purchaseRecordsSchema.parse(await listPurchases(ctx, { unheaded: q.data.heads === "missing" })));
  } catch (error) {
    return moduleFailure(error, "api/v1/admin/inventory/purchases");
  }
}

/** POST /api/v1/admin/inventory/purchases — a bill the school paid outside the app; billFileId is the caller's upload ticket. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRole("ADMIN", "ACCOUNTS");
    const parsed = purchaseRecordSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(purchaseRecordSchema.parse(await recordPurchase(ctx, parsed.data, { ticket: parsed.data.billFileId })));
  } catch (error) {
    return moduleFailure(error, "api/v1/admin/inventory/purchases");
  }
}
