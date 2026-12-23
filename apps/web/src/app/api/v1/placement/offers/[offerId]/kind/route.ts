import { offerKindSaveSchema, offerViewSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { cellActorForOffer, setOfferKind } from "@/lib/placement";
import { moduleFailure } from "@/lib/rule-refusal";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";

type Params = { params: Promise<{ offerId: string }> };

/** POST /api/v1/placement/offers/{offerId}/kind — Whether an offer is a job, an internship, or an internship that may lead to a job. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("TPO");
    const p = await params;
    const parsed = offerKindSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(offerViewSchema.parse(await setOfferKind(await cellActorForOffer(ctx, p.offerId), p.offerId, parsed.data.kind, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/placement/offers/[offerId]/kind");
  }
}
