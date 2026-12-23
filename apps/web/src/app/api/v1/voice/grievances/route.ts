import { grievanceFileSchema, voiceSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { fileGrievance } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { COMPLAINT_ROLES } from "@/lib/cases/party";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/voice/grievances — A student raises a grievance, due in fifteen working days; a student or a member of staff complains of harassment or ragging. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles(...COMPLAINT_ROLES);
    const parsed = grievanceFileSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const b = parsed.data;
    return ok(voiceSchema.parse(await fileGrievance(ctx, b)));
  } catch (error) {
    return moduleFailure(error, "api/v1/voice/grievances");
  }
}
