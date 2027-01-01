import { COMMITTEE_STAFF_ROLES, committeeSaveSchema, committeesQuerySchema, committeesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { listCommittees, saveCommittee } from "@/lib/iqac";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/committees — The committees with their members and meetings; a sitting member, without another desk, sees their own. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles(...COMMITTEE_STAFF_ROLES);
    const parsed = committeesQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(committeesSchema.parse(await listCommittees(ctx, parsed.data.all)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/committees");
  }
}

/** POST /api/v1/iqac/committees — The office adds a committee. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = committeeSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const b = parsed.data;
    return ok(committeesSchema.parse(await saveCommittee(ctx, b)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/committees");
  }
}
