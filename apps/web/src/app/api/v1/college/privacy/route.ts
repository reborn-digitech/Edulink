import { privacyDeskQuerySchema, privacyDeskSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok } from "@/lib/api-v1";
import { privacyDesk } from "@/lib/data-requests";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/college/privacy — The register: requests about data, breaches, and who was shown the notice. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = privacyDeskQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(privacyDeskSchema.parse(await privacyDesk(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/privacy");
  }
}
