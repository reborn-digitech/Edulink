import { iqacCycleDatesSchema, iqacCyclesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { changeCycleDates } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/iqac/cycles/{cycleId}/dates — New dates for an open cycle: the figures are counted again over them, and what was written stays. */
export async function POST(request: Request, { params }: { params: Promise<{ cycleId: string }> }) {
  try {
    const ctx = await requireApiRoles("IQAC", "ADMIN");
    const p = await params;
    const parsed = iqacCycleDatesSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(iqacCyclesSchema.parse(await changeCycleDates(ctx, p.cycleId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/cycles/[cycleId]/dates");
  }
}
