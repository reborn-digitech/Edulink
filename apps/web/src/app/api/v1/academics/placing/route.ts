import { placingQuerySchema, placingResultSchema, placingSaveSchema, placingSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { placeStudents, placingDesk } from "@/lib/college-placing";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/academics/placing — The students of a year, and what is not on record of each. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = placingQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(placingSchema.parse(await placingDesk(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/placing");
  }
}

/** POST /api/v1/academics/placing — Category and seat filled in, or shown first with `preview`. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = placingSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(placingResultSchema.parse(await placeStudents(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/placing");
  }
}
