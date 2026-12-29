import { examActionResultSchema, myUnfairMeansSchema, myUnfairWriteSchema } from "@edulink/contracts";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { myUnfairMeans, writeMyUnfair } from "@/lib/exam-unfair";

/** GET /api/v1/exam-cell/mine/unfair-means — A student's own cases of unfair means, each once a notice or a decision stands. Never a guardian's to read. */
export async function GET() {
  try {
    return ok(myUnfairMeansSchema.parse(await myUnfairMeans(await requireApiRoles("STUDENT"))));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/mine/unfair-means");
  }
}

/** POST /api/v1/exam-cell/mine/unfair-means — The student's reply before the decision, or their appeal after it. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("STUDENT");
    const parsed = myUnfairWriteSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examActionResultSchema.parse(await writeMyUnfair(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/mine/unfair-means");
  }
}
