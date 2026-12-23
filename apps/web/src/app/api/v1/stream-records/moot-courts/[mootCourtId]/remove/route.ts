import { streamRecordsIdSchema } from "@edulink/contracts";
import { ok } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { removeMootCourt } from "@/lib/stream-records";

/** POST /api/v1/stream-records/moot-courts/{mootCourtId}/remove — a moot entered twice or never held, taken off the record (audited streamRecords.moot.remove). */
export async function POST(_request: Request, { params }: { params: Promise<{ mootCourtId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "HOD", "FACULTY");
    return ok(streamRecordsIdSchema.parse(await removeMootCourt(ctx, (await params).mootCourtId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/stream-records/moot-courts/remove");
  }
}
