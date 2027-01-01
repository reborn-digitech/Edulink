import { notRegisteredQuerySchema, notRegisteredSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { notRegistered } from "@/lib/academics-registration";
import { apiInvalid, ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/academics/registration/missing — the students registered on nothing in a term though their semester's courses are offered. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = notRegisteredQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(notRegisteredSchema.parse(await notRegistered(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/registration/missing");
  }
}
