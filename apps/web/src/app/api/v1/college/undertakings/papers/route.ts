import { undertakingsPaperDoneSchema, undertakingsPaperSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { markPapers } from "@/lib/ragging-undertakings";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/college/undertakings/papers — Several students' undertakings, theirs and their parents', given on paper on one day. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = undertakingsPaperSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(undertakingsPaperDoneSchema.parse(await markPapers(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/undertakings/papers");
  }
}
