import { okSchema, undertakingSaveSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { saveUndertaking } from "@/lib/ragging-undertakings";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/college/undertakings/{studentMembershipId} — Record or correct one student's undertakings of a year. */
export async function POST(request: Request, { params }: { params: Promise<{ studentMembershipId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const { studentMembershipId } = await params;
    const parsed = undertakingSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await saveUndertaking(ctx, studentMembershipId, parsed.data);
    return ok(okSchema.parse({ ok: true }));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/undertakings/[studentMembershipId]");
  }
}
