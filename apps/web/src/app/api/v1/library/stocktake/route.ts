import { libraryStockTakeActionSchema, libraryStockTakeSchema } from "@edulink/contracts";
import { afterResponse } from "@/lib/after-response";
import { requireApiRoles } from "@/lib/api-roles";
import { stockTake, stockTakeAction } from "@/lib/library";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/library/stocktake — The running stock-take: copies seen and not yet seen. */
export async function GET() {
  try {
    const ctx = await requireApiRoles("LIBRARIAN", "ADMIN", "PRINCIPAL", "IQAC");
    return ok(libraryStockTakeSchema.parse(await stockTake(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/library/stocktake");
  }
}

/** POST /api/v1/library/stocktake — Start or finish a stock-take. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("LIBRARIAN", "ADMIN");
    const parsed = libraryStockTakeActionSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const b = parsed.data;
    return ok(libraryStockTakeSchema.parse(await stockTakeAction(ctx, b.action, afterResponse("library.stocktake"))));
  } catch (error) {
    return moduleFailure(error, "api/v1/library/stocktake");
  }
}
