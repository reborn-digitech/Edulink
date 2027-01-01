import { libraryMinimumSaveSchema, libraryStockSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { libraryStock, saveLibraryMinimum } from "@/lib/library-register";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/library/stock — A college's books, volumes and journals by department, beside AICTE's numbers and the college's own. */
export async function GET() {
  try {
    const ctx = await requireApiRoles("LIBRARIAN", "ADMIN", "PRINCIPAL", "IQAC");
    return ok(libraryStockSchema.parse(await libraryStock(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/library/stock");
  }
}

/** POST /api/v1/library/stock — The numbers the college holds a department, or the whole college, to. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("LIBRARIAN", "ADMIN");
    const parsed = libraryMinimumSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(libraryStockSchema.parse(await saveLibraryMinimum(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/library/stock");
  }
}
