import { attendAgainListSchema, attendAgainQuerySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { attendAgainList } from "@/lib/academics-registration";
import { apiInvalid, ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/academics/attend-again — the students who must attend a subject's classes again before they sit its examination. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "EXAM_CONTROLLER");
    const parsed = attendAgainQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(attendAgainListSchema.parse(await attendAgainList(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/attend-again");
  }
}
