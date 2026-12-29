import { researchItemCheckSchema, researchRegisterSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { checkResearchItem } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/research/{itemId}/check — The quality desk marks an entry as checked against its paper, or takes that back. */
export async function POST(request: Request, { params }: { params: Promise<{ itemId: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const parsed = researchItemCheckSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(researchRegisterSchema.parse(await checkResearchItem(ctx, (await params).itemId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/research/[itemId]/check");
  }
}
