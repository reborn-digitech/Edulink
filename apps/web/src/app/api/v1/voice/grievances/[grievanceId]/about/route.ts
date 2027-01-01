import { grievanceAboutSchema, voiceSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { sayWhomMyGrievanceIsAbout } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/voice/grievances/{grievanceId}/about — The student says whom an ordinary complaint is about, or puts that right. */
export async function POST(request: Request, { params }: { params: Promise<{ grievanceId: string }> }) {
  try {
    const ctx = await requireApiRoles("STUDENT");
    const { grievanceId } = await params;
    const parsed = grievanceAboutSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(voiceSchema.parse(await sayWhomMyGrievanceIsAbout(ctx, grievanceId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/voice/grievances/[grievanceId]/about");
  }
}
