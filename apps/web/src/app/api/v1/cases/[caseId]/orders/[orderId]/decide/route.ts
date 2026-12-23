import { caseOrderDecideSchema, okSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { caseDoor, decideOrder } from "@/lib/cases/orders";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

type Params = { params: Promise<{ caseId: string; orderId: string }> };

/** POST /api/v1/cases/{caseId}/orders/{orderId}/decide — The decision on a proposal, by another person than its proposer. */
export async function POST(request: Request, { params }: Params) {
  try {
    const person = caseDoor(await requireApiRoles(...SIGNED_IN_STAFF_ROLES));
    const parsed = caseOrderDecideSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const p = await params;
    await decideOrder(person, p.caseId, p.orderId, parsed.data);
    return ok(okSchema.parse({ ok: true }));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/[caseId]/orders/[orderId]/decide");
  }
}
