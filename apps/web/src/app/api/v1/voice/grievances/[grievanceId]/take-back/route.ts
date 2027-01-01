import { grievanceTakeBackSchema, voiceSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { takeBackMyGrievanceStep } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/voice/grievances/{grievanceId}/take-back — The student takes back something they wrote. */
export async function POST(request: Request, { params }: { params: Promise<{ grievanceId: string }> }) {
  try {
    const ctx = await requireApiRoles("STUDENT");
    const { grievanceId } = await params;
    const parsed = grievanceTakeBackSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(voiceSchema.parse(await takeBackMyGrievanceStep(ctx, grievanceId, parsed.data.stepId, parsed.data.note)));
  } catch (error) {
    return moduleFailure(error, "api/v1/voice/grievances/[grievanceId]/take-back");
  }
}
