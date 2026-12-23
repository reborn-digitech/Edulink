import { placingQuerySchema, placingResultSchema, placingSheetSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { placeFromSheet, placingSheet } from "@/lib/college-placing";
import { apiInvalid, budget, EXPORT_BUDGET, ok, readJson } from "@/lib/api-v1";
import { toCsv } from "@/lib/csv";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/academics/placing/sheet — The list as CSV, for the office to fill in (audited). */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = placingQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const refused = await budget(`export:${ctx.user.id}`, EXPORT_BUDGET.limit, EXPORT_BUDGET.windowMs);
    if (refused) return refused;
    const sheet = await placingSheet(ctx, parsed.data);
    // The byte-order mark is what makes Excel read Hindi and Marathi words as they are written.
    return new Response(`\uFEFF${toCsv(sheet.rows, sheet.headers)}`, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${sheet.filename}"`, "cache-control": "private, no-store" } });
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/placing/sheet");
  }
}

/** POST /api/v1/academics/placing/sheet — The list pasted back: it fills blanks only. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = placingSheetSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(placingResultSchema.parse(await placeFromSheet(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/placing/sheet");
  }
}
