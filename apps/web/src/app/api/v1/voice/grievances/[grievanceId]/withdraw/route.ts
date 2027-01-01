import { grievanceWithdrawSchema, voiceSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { withdrawMyGrievance } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/voice/grievances/{grievanceId}/withdraw — The student withdraws an ordinary complaint that is not decided yet. */
export async function POST(request: Request, { params }: { params: Promise<{ grievanceId: string }> }) {
  try {
    const ctx = await requireApiRoles("STUDENT");
    const { grievanceId } = await params;
    const parsed = grievanceWithdrawSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(voiceSchema.parse(await withdrawMyGrievance(ctx, grievanceId, parsed.data.note)));
  } catch (error) {
    return moduleFailure(error, "api/v1/voice/grievances/[grievanceId]/withdraw");
  }
}
