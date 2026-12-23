import { conductPaperDoneSchema, conductPaperSchema, conductSignersQuerySchema, conductSignersSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { conductSigners, markPaper } from "@/lib/conduct";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/conduct/signatures — Who of a class has signed a version, and how. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = conductSignersQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(conductSignersSchema.parse(await conductSigners(ctx, parsed.data.codeId, parsed.data.classId ?? null)));
  } catch (error) {
    return moduleFailure(error, "api/v1/conduct/signatures");
  }
}

/** POST /api/v1/conduct/signatures — The office marks students as having signed on paper. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = conductPaperSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(conductPaperDoneSchema.parse({ ok: true, ...(await markPaper(ctx, parsed.data)) }));
  } catch (error) {
    return moduleFailure(error, "api/v1/conduct/signatures");
  }
}
