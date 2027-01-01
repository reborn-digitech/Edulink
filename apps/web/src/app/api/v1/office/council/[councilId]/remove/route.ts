import { studentCouncilViewSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { removeCouncil } from "@/lib/council-notices";
import { ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/office/council/{councilId}/remove — the office takes off a council entered by mistake (audited). */
export async function POST(_request: Request, { params }: { params: Promise<{ councilId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    return ok(studentCouncilViewSchema.parse(await removeCouncil(ctx, (await params).councilId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/office/council/[councilId]/remove");
  }
}
