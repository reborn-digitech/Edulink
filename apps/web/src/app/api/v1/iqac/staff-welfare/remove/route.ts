import { staffWelfareSchema, welfareRemoveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { removeWelfare } from "@/lib/staff-welfare";

/** POST /api/v1/iqac/staff-welfare/remove — Take a measure, or one paper of it, off the year's list. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = welfareRemoveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(staffWelfareSchema.parse(await removeWelfare(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/staff-welfare/remove");
  }
}
