import { iqacCycleReopenSchema, iqacCyclesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { reopenCycle } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/cycles/{cycleId}/reopen — A closed cycle open again with everything in it; the reason is for the log. */
export async function POST(request: Request, { params }: { params: Promise<{ cycleId: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const p = await params;
    const parsed = iqacCycleReopenSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(iqacCyclesSchema.parse(await reopenCycle(ctx, p.cycleId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/cycles/[cycleId]/reopen");
  }
}
