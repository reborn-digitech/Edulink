import { COMMITTEE_STAFF_ROLES, portalEntrySaveSchema, portalEntrySchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { savePortalEntry } from "@/lib/committee-portal";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/committees/{committeeId}/portal — The internal committee's entry on the Government's portal: when, by whom it is looked after, and when it was last brought up to date. */
export async function POST(request: Request, { params }: { params: Promise<{ committeeId: string }> }) {
  try {
    const ctx = await requireApiRoles(...COMMITTEE_STAFF_ROLES);
    const parsed = portalEntrySaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(portalEntrySchema.parse(await savePortalEntry(ctx, (await params).committeeId, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/committees/[committeeId]/portal");
  }
}
