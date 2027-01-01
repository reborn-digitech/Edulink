import { staffWelfareSchema, welfareQuerySchema, welfareSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { saveWelfare, staffWelfare } from "@/lib/staff-welfare";

/** GET /api/v1/iqac/staff-welfare — A year's welfare measures for staff and how many used each. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN", "PRINCIPAL");
    const parsed = welfareQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(staffWelfareSchema.parse(await staffWelfare(ctx, parsed.data.year)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/staff-welfare");
  }
}

/** POST /api/v1/iqac/staff-welfare — Add a measure, or put it right with the version read. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = welfareSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(staffWelfareSchema.parse(await saveWelfare(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/staff-welfare");
  }
}
