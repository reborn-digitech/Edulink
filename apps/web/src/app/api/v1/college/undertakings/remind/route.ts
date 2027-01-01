import { undertakingsRemindedSchema, undertakingsRemindSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { remindMissing } from "@/lib/ragging-undertakings";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/college/undertakings/remind — Tell a course's students, and their guardians, whose undertaking of this year is missing. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = undertakingsRemindSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(undertakingsRemindedSchema.parse(await remindMissing(ctx, parsed.data.course)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/undertakings/remind");
  }
}
