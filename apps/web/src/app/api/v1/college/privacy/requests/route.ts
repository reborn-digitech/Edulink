import { dataRequestEntrySchema, privacyDeskSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { enterRequest, privacyDesk } from "@/lib/data-requests";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/college/privacy/requests — Enter a request made on paper or in person. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = dataRequestEntrySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await enterRequest(ctx, parsed.data);
    return ok(privacyDeskSchema.parse(await privacyDesk(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/privacy/requests");
  }
}
