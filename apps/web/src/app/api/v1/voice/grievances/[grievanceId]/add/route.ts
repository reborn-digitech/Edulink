import { grievanceAddSchema, voiceSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { addToMyGrievance } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/voice/grievances/{grievanceId}/add — The student adds facts or a paper, or answers the college's question. */
export async function POST(request: Request, { params }: { params: Promise<{ grievanceId: string }> }) {
  try {
    const ctx = await requireApiRoles("STUDENT");
    const { grievanceId } = await params;
    const parsed = grievanceAddSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(voiceSchema.parse(await addToMyGrievance(ctx, grievanceId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/voice/grievances/[grievanceId]/add");
  }
}
