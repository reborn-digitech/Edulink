import { internshipDiarySchema, internshipViewSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { removeDiaryEntry } from "@/lib/placement-internships";
import { moduleFailure } from "@/lib/rule-refusal";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";

type Params = { params: Promise<{ internshipId: string }> };

/** POST /api/v1/student/internships/{internshipId}/diary/remove — The student takes off a day written by mistake. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("STUDENT");
    const p = await params;
    const parsed = internshipDiarySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(internshipViewSchema.parse(await removeDiaryEntry(ctx, p.internshipId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/student/internships/[internshipId]/diary/remove");
  }
}
