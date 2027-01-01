import { lectureTaughtSchema, lectureTopicResultSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveLectureTopic } from "@/lib/lecture-changes";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

type Params = { params: Promise<{ lectureId: string }> };

/** POST /api/v1/academics/lectures/{lectureId}/topic — What was taught in a class, and what kind of class it was, without its marks. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD");
    const p = await params;
    const parsed = lectureTaughtSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(lectureTopicResultSchema.parse(await saveLectureTopic(ctx, p.lectureId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/academics/lectures/[lectureId]/topic");
  }
}
