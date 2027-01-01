import { collegeSavedSchema, universityPaymentVoidBodySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { voidRemittance } from "@/lib/university-dues";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ remittanceId: string }> };

/** POST /api/v1/accounts/university-dues/{remittanceId}/void — take back a payment noted wrongly, with the reason; it stays listed and is no longer counted. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("ACCOUNTS", "ADMIN");
    const { remittanceId } = await params;
    const parsed = universityPaymentVoidBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(collegeSavedSchema.parse(await voidRemittance(ctx, remittanceId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/accounts/university-dues/[remittanceId]/void");
  }
}
