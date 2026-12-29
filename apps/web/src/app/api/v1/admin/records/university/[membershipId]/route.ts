import { collegeNumbersSchema, universitySaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";
import { saveUniversity } from "@/lib/university-registration";

/** POST /api/v1/admin/records/university/[membershipId]: one student's registration written whole, to correct it or take a step back. */
export async function POST(request: Request, { params }: { params: Promise<{ membershipId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const { membershipId } = await params;
    const parsed = universitySaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(collegeNumbersSchema.parse(await saveUniversity(ctx, membershipId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/admin/records/university/[membershipId]");
  }
}
