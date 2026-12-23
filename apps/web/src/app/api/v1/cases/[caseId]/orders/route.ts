import { caseOrderProposeSchema, caseOrdersSchema, createdIdSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { caseDoor, proposeOrder, readOrders } from "@/lib/cases/orders";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

type Params = { params: Promise<{ caseId: string }> };

/** GET /api/v1/cases/{caseId}/orders — What was asked, proposed and ordered; written down as an opening before it is answered. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const person = caseDoor(await requireApiRoles(...SIGNED_IN_STAFF_ROLES));
    return ok(caseOrdersSchema.parse(await readOrders(person, (await params).caseId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/[caseId]/orders");
  }
}

/** POST /api/v1/cases/{caseId}/orders — Propose a punishment, or interim relief in a harassment case; another person decides. */
export async function POST(request: Request, { params }: Params) {
  try {
    const person = caseDoor(await requireApiRoles(...SIGNED_IN_STAFF_ROLES));
    const parsed = caseOrderProposeSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const p = await params;
    return ok(createdIdSchema.parse(await proposeOrder(person, p.caseId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/[caseId]/orders");
  }
}
