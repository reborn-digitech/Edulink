import { collegeFeeAboveBodySchema, collegeFeeStructureSavedSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { allowAboveOrder } from "@/lib/fee-approval";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ structureId: string }> };

/** POST /api/v1/accounts/fee-structures/{structureId}/above — the principal's reason for a fee above the authority's order; the structure is then published. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("PRINCIPAL");
    const { structureId } = await params;
    const parsed = collegeFeeAboveBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const { published } = await allowAboveOrder(ctx, structureId, parsed.data);
    return ok(collegeFeeStructureSavedSchema.parse({ id: structureId, published }));
  } catch (error) {
    return moduleFailure(error, "api/v1/accounts/fee-structures/[structureId]/above");
  }
}
