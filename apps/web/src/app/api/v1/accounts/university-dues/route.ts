import { collegeSavedSchema, universityDuesQuerySchema, universityDuesSchema, universityPaymentBodySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { noteRemittance, universityDues } from "@/lib/university-dues";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/accounts/university-dues — what was collected for the university in a year, by head, and the payments noted to it. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ACCOUNTS", "ADMIN", "PRINCIPAL");
    const parsed = universityDuesQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(universityDuesSchema.parse(await universityDues(ctx, parsed.data.academicYearId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/accounts/university-dues");
  }
}

/** POST /api/v1/accounts/university-dues — note a payment the college's bank made to the university: head, year, day, amount and reference. No money moves. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ACCOUNTS", "ADMIN");
    const parsed = universityPaymentBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(collegeSavedSchema.parse(await noteRemittance(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/accounts/university-dues");
  }
}
