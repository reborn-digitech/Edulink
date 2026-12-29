import { examActionResultSchema, unfairCaseSchema, unfairWriteSchema } from "@edulink/contracts";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { unfairCase, writeUnfair } from "@/lib/exam-unfair";

type Params = { params: Promise<{ malpracticeId: string }> };

/** GET /api/v1/exam-cell/malpractice/{malpracticeId}/steps — One case of unfair means whole, for the exam controller and the principal. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER", "PRINCIPAL");
    return ok(unfairCaseSchema.parse(await unfairCase(ctx, (await params).malpracticeId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/malpractice/[malpracticeId]/steps");
  }
}

/** POST /api/v1/exam-cell/malpractice/{malpracticeId}/steps — A step entered or struck out, the report put right, or the case kept beyond its years. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER", "PRINCIPAL");
    const parsed = unfairWriteSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(examActionResultSchema.parse(await writeUnfair(ctx, (await params).malpracticeId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/malpractice/[malpracticeId]/steps");
  }
}
