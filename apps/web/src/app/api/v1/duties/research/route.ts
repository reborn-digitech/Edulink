import { researchDeskSchema, listPageQuerySchema } from "@edulink/contracts";
import { apiInvalid, ok } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { researchDesk } from "@/lib/duty-desks";

/** GET /api/v1/duties/research — the research dean's read: the college's research register, each teacher's API-score inputs, the years. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "FACULTY", "HOD");
    const parsed = listPageQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(researchDeskSchema.parse(await researchDesk(ctx, parsed.data.page)));
  } catch (error) {
    return moduleFailure(error, "api/v1/duties/research");
  }
}
