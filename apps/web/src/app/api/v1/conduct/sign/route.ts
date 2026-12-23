import { conductSignSchema, okSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { signConduct } from "@/lib/conduct";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/conduct/sign — The student signs the version in force. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("STUDENT");
    const parsed = conductSignSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await signConduct(ctx, parsed.data.codeId);
    return ok(okSchema.parse({ ok: true }));
  } catch (error) {
    return moduleFailure(error, "api/v1/conduct/sign");
  }
}
