import { caseEnterSchema, caseListQuerySchema, caseListSchema, caseWrittenSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { caseList, enterCase } from "@/lib/cases/work";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** GET /api/v1/cases — The cases the caller may see, with no name in them. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const parsed = caseListQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(caseListSchema.parse(await caseList(ctx, parsed.data.page)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases");
  }
}

/** POST /api/v1/cases — A complaint that came on paper, by the helpline, or from a parent, a teacher or the squad. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles(...SIGNED_IN_STAFF_ROLES);
    const parsed = caseEnterSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(caseWrittenSchema.parse(await enterCase(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases");
  }
}
