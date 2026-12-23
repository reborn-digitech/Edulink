import { conductCodeSaveSchema, conductSchema, createdIdSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { conductFor, writeVersion } from "@/lib/conduct";
import { moduleFailure } from "@/lib/rule-refusal";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";

/** GET /api/v1/conduct — The college's code of conduct, and whether the caller has signed it. */
export async function GET() {
  try {
    return ok(conductSchema.parse(await conductFor(await requireApiRoles(...SIGNED_IN_STAFF_ROLES, "STUDENT"))));
  } catch (error) {
    return moduleFailure(error, "api/v1/conduct");
  }
}

/** POST /api/v1/conduct — A new version, which every student signs again from its first day. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = conductCodeSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(createdIdSchema.parse(await writeVersion(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/conduct");
  }
}
