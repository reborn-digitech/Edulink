import { collegeFeeOrderBodySchema, collegeFeeStructureSavedSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveFeeOrder } from "@/lib/fee-approval";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ structureId: string }> };

/** POST /api/v1/accounts/fee-structures/{structureId}/order — the authority's order on a structure that stands: its amount, day and last session, typed later or corrected. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("ACCOUNTS", "ADMIN");
    const { structureId } = await params;
    const parsed = collegeFeeOrderBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const { published } = await saveFeeOrder(ctx, structureId, parsed.data);
    return ok(collegeFeeStructureSavedSchema.parse({ id: structureId, published }));
  } catch (error) {
    return moduleFailure(error, "api/v1/accounts/fee-structures/[structureId]/order");
  }
}
